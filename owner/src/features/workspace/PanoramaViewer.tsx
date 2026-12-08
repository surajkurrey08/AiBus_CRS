import { useEffect, useRef, useState } from "react";

/** Equirectangular 2:1 panorama renderer; no generated or substituted imagery. */
export function PanoramaViewer({ src }: { src: string }) {
  const canvas = useRef<HTMLCanvasElement>(null); const reset = useRef<() => void>(() => {}); const [error, setError] = useState("");
  useEffect(() => {
    const target = canvas.current!; const gl = target.getContext("webgl"); if (!gl) { setError("360° view requires a browser with WebGL support."); return; }
    setError(""); let disposed = false; let ready = false; let dragging = false; let x = 0; let y = 0; let yaw = 0; let pitch = 0; let fov = 75;
    function shader(type: number, code: string) { const s = gl!.createShader(type)!; gl!.shaderSource(s, code); gl!.compileShader(s); if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw Error("Panorama renderer could not initialize."); return s; }
    let program: WebGLProgram; let vertex: WebGLShader; let fragment: WebGLShader;
    try {
      vertex = shader(gl.VERTEX_SHADER, "attribute vec2 p; varying vec2 uv; void main(){uv=p;gl_Position=vec4(p,0.,1.);}");
      fragment = shader(gl.FRAGMENT_SHADER, "precision mediump float; varying vec2 uv; uniform sampler2D image; uniform vec2 size; uniform vec3 pose; void main(){ vec3 r=normalize(vec3(uv.x*size.x/size.y*tan(pose.z/2.),uv.y*tan(pose.z/2.),-1.)); float cp=cos(pose.y),sp=sin(pose.y); r=vec3(r.x,cp*r.y-sp*r.z,sp*r.y+cp*r.z); float cy=cos(pose.x),sy=sin(pose.x); r=vec3(cy*r.x-sy*r.z,r.y,sy*r.x+cy*r.z); vec2 st=vec2(fract(atan(r.z,r.x)/6.2831853+.5),.5-asin(clamp(r.y,-1.,1.))/3.14159265);gl_FragColor=texture2D(image,st);}");
      program = gl.createProgram()!; gl.attachShader(program, vertex); gl.attachShader(program, fragment); gl.linkProgram(program); if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error("Panorama renderer could not initialize.");
    } catch (e) { setError((e as Error).message); return; }
    gl.useProgram(program); const buffer = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "p"); gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const texture = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, texture); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const draw = () => { if (disposed || !ready) return; const dpr = Math.min(window.devicePixelRatio || 1, 2); target.width = Math.max(1, target.clientWidth * dpr); target.height = Math.max(1, target.clientHeight * dpr); gl.viewport(0, 0, target.width, target.height); gl.uniform2f(gl.getUniformLocation(program, "size"), target.width, target.height); gl.uniform3f(gl.getUniformLocation(program, "pose"), yaw, pitch, fov * Math.PI / 180); gl.drawArrays(gl.TRIANGLES, 0, 6); };
    reset.current = () => { yaw = 0; pitch = 0; fov = 75; draw(); };
    const image = new Image(); image.crossOrigin = "anonymous";
    image.onload = () => { if (disposed) return; if (Math.abs(image.width / image.height - 2) > 0.15) { setError("Use an equirectangular panorama image with a 2:1 aspect ratio."); return; } try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); ready = true; draw(); } catch { setError("Panorama could not be loaded. Its image host must allow cross-origin access."); } };
    image.onerror = () => { if (!disposed) setError("Panorama image is unavailable or its host does not allow cross-origin access."); }; image.src = src;
    const down = (e: PointerEvent) => { dragging = true; x = e.clientX; y = e.clientY; target.setPointerCapture?.(e.pointerId); };
    const move = (e: PointerEvent) => { if (!dragging) return; yaw -= (e.clientX - x) * .005; pitch = Math.max(-1.5, Math.min(1.5, pitch + (e.clientY - y) * .005)); x = e.clientX; y = e.clientY; draw(); };
    const up = () => { dragging = false; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); fov = Math.max(30, Math.min(100, fov + e.deltaY * .04)); draw(); };
    const key = (e: KeyboardEvent) => { if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return; e.preventDefault(); if (e.key === "ArrowLeft") yaw -= .1; if (e.key === "ArrowRight") yaw += .1; if (e.key === "ArrowUp") pitch += .1; if (e.key === "ArrowDown") pitch -= .1; pitch = Math.max(-1.5, Math.min(1.5, pitch)); draw(); };
    target.addEventListener("pointerdown", down); target.addEventListener("pointermove", move); target.addEventListener("pointerup", up); target.addEventListener("pointercancel", up); target.addEventListener("wheel", wheel, { passive: false }); target.addEventListener("keydown", key); window.addEventListener("resize", draw);
    return () => { disposed = true; image.onload = null; image.onerror = null; target.removeEventListener("pointerdown", down); target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", up); target.removeEventListener("pointercancel", up); target.removeEventListener("wheel", wheel); target.removeEventListener("keydown", key); window.removeEventListener("resize", draw); gl.deleteTexture(texture); gl.deleteBuffer(buffer); gl.deleteProgram(program); gl.deleteShader(vertex); gl.deleteShader(fragment); };
  }, [src]);
  return <div><p>Drag or use arrow keys to look around. Scroll to zoom.</p>{error && <p role="alert" className="op-alert error">{error}</p>}<canvas ref={canvas} className="ow-panorama" tabIndex={0} aria-label="360-degree vehicle panorama. Arrow keys rotate the view." /><button className="op-btn" onClick={() => reset.current()}>Reset view</button></div>;
}
