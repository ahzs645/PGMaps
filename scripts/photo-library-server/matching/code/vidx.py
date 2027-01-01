import json, os, torch, numpy as np, time
from PIL import Image, ImageOps
from transformers import AutoModel

T = time.time()
d = os.environ.get("MATCH_DEVICE", "mps")
m = AutoModel.from_pretrained("facebook/dinov2-small").to(d).eval()
mu = torch.tensor([0.485, 0.456, 0.406]).view(3, 1, 1)
sd = torch.tensor([0.229, 0.224, 0.225]).view(3, 1, 1)


def desc(files, size=(308, 238)):
    o = []
    with torch.no_grad():
        for k in range(0, len(files), 48):
            b = torch.stack(
                [
                    (
                        torch.from_numpy(
                            np.asarray(ImageOps.exif_transpose(Image.open(f)).convert("RGB").resize(size, Image.BILINEAR)).copy()
                        )
                        .permute(2, 0, 1)
                        .float()
                        / 255
                        - mu
                    )
                    / sd
                    for f in files[k : k + 48]
                ]
            ).to(d)
            y = m(b).last_hidden_state
            v = torch.cat([torch.nn.functional.normalize(y[:, 0], dim=1), torch.nn.functional.normalize(y[:, 1:].mean(1), dim=1)], 1)
            o.append(torch.nn.functional.normalize(v, dim=1).cpu().half().numpy())
    return np.concatenate(o)


if __name__ == "__main__":
    n = len(json.load(open("v/cams.json")))
    np.save("v/desc.npy", desc([f"v/{i:05d}.png" for i in range(n)]))
    print("views", n, round(time.time() - T))
