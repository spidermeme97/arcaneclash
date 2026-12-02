// Rilevamento capacità del dispositivo all'avvio: decide il percorso migliore e i messaggi di errore.
export interface Capabilities {
  webgl2: boolean;
  webgpu: boolean;
  /** false se il browser usa un renderer software (accelerazione hardware disattivata) */
  hardwareAcceleration: boolean;
  gpuRenderer: string;
  cameraApi: boolean;
  wasm: boolean;
  secureContext: boolean;
  touchOnly: boolean;
}

const SOFTWARE_RENDERERS = /swiftshader|llvmpipe|software|basic render|microsoft basic/i;

export function detectCapabilities(): Capabilities {
  let webgl2 = false;
  let gpuRenderer = 'sconosciuto';
  let hardwareAcceleration = true;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (gl) {
      webgl2 = true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      if (ext) gpuRenderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
      hardwareAcceleration = !SOFTWARE_RENDERERS.test(gpuRenderer);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    webgl2 = false;
  }
  return {
    webgl2,
    webgpu: typeof navigator !== 'undefined' && 'gpu' in navigator,
    hardwareAcceleration,
    gpuRenderer,
    cameraApi: !!navigator.mediaDevices?.getUserMedia,
    wasm: typeof WebAssembly === 'object',
    secureContext: window.isSecureContext,
    touchOnly: matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches,
  };
}

export async function hasVideoInput(): Promise<boolean> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.some((d) => d.kind === 'videoinput');
  } catch {
    return false;
  }
}
