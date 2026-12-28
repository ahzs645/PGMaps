/** Opt-in for local software WebGPU tests with the compiled worker staged. */
export const forestWebGPU = {
  executablePath: process.env.PGMAPS_PLAYWRIGHT_EXECUTABLE_PATH,
  args: [
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan',
    '--use-vulkan=swiftshader',
    '--disable-gpu-sandbox',
  ],
}
