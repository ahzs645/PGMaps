"""The model drawn by the graphics card: the same picture and distances as casting a ray for each pixel, in a few milliseconds.

It needs a card that can draw without a screen (EGL). Where there is none, `ready()` says no and rm.py casts rays.
"""

import math

import numpy as np

FAR = 5000
VERTEX = """#version 330
in vec3 place; in vec3 paint; in vec3 facing;
uniform vec3 eye; uniform mat3 turn; uniform vec4 lens; uniform vec2 size;
out vec3 from_eye; flat out vec3 colour;
void main() {
  from_eye = place - eye;
  // Right, down and ahead of the camera, as cam.rays has them. The picture's first row is the buffer's first.
  vec3 at = turn * from_eye;
  gl_Position = vec4(2 * (lens.x * at.xy + lens.yz * at.z) / size - at.z, at.z - 0.04, at.z);
  colour = clamp(paint * (0.5 + 0.5 * abs(dot(facing, vec3(0.45, 0.8, 0.4)))), 0, 1);
}"""
FRAGMENT = """#version 330
in vec3 from_eye; flat in vec3 colour;
layout(location = 0) out vec4 seen; layout(location = 1) out float far;
void main() {
  far = length(from_eye);
  // Written out, so that near and far things are told apart equally well.
  gl_FragDepth = far / 5000.0;
  seen = vec4(colour, 1);
}"""
_gl = {}


def ready():
    if "context" not in _gl:
        try:
            import moderngl

            context = moderngl.create_standalone_context(backend="egl", require=330)
            # A drawing program that runs on the processor is slower than casting rays.
            soft = any(word in context.info["GL_RENDERER"].lower() for word in ("llvmpipe", "softpipe", "swrast"))
            _gl["context"] = None if soft else context
            if not soft:
                context.enable_only(moderngl.DEPTH_TEST)
                _gl["program"] = context.program(vertex_shader=VERTEX, fragment_shader=FRAGMENT)
        except Exception as error:
            print("The model is drawn by the processor:", repr(error)[:200], flush=True)
            _gl["context"] = None
    return _gl["context"] is not None


def _model(level, mesh):
    kept = _gl.setdefault("models", {})
    if level not in kept:
        while len(kept) >= 6:
            for part in kept.pop(next(iter(kept))):
                part.release()
        context = _gl["context"]
        each = np.empty((len(mesh.V), 3, 9), np.float32)
        each[:, :, :3] = mesh.V
        each[:, :, 3:6] = mesh.rgb[:, None]
        each[:, :, 6:] = mesh.n[:, None]
        vertices = context.buffer(each.tobytes())
        kept[level] = (context.vertex_array(_gl["program"], [(vertices, "3f 3f 3f", "place", "paint", "facing")]), vertices)
    return kept[level][0]


def _canvas(wide, high):
    kept = _gl.setdefault("canvases", {})
    if (wide, high) not in kept:
        while len(kept) >= 8:
            for part in kept.pop(next(iter(kept))):
                part.release()
        context = _gl["context"]
        seen, far = context.renderbuffer((wide, high), 4), context.renderbuffer((wide, high), 1, dtype="f4")
        depth = context.depth_renderbuffer((wide, high))
        kept[wide, high] = (context.framebuffer([seen, far], depth), context.framebuffer([far]), seen, far, depth)
    return kept[wide, high][:2]


def draw(camera, eye, turn, level, mesh, wide, high):
    """The picture, and how far each pixel's surface is along its ray: NaN where there is none."""
    (canvas, only_far), model, program = _canvas(wide, high), _model(level, mesh), _gl["program"]
    program["eye"].value = tuple(float(one) for one in eye)
    program["turn"].write(np.asarray(turn, np.float32).T.tobytes())
    focal = wide / 2 / math.tan(math.radians(camera["hfov"] / 2))
    middle = wide / 2 + camera.get("shiftX", 0) * wide, high / 2 + camera.get("shiftY", 0) * wide
    program["lens"].value = (focal, *middle, 0)
    program["size"].value = (wide, high)
    canvas.clear(0.8, 0.88, 0.96, 1, depth=1)
    only_far.clear(-1)
    canvas.use()
    model.render()
    picture = np.frombuffer(canvas.read(components=3, attachment=0, alignment=1), np.uint8).reshape(high, wide, 3)
    far = np.frombuffer(canvas.read(components=1, attachment=1, dtype="f4", alignment=1), np.float32).reshape(high, wide).copy()
    far[far < 0] = np.nan
    return picture, far
