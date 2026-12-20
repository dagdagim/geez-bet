// Draws the ground (track, infield, far side) in true perspective with WebGL, including motion blur.

export type GroundView = {
  width: number; height: number; // canvas pixels
  zoom: number; anchorX: number; anchorY: number;
  horizon: number; focal: number; cameraHeight: number; cameraX: number;
  /** How far the camera moves while one frame is exposed. */
  blur: number;
  finish: number;
};

const VERTEX = `#version 300 es
in vec2 at; void main() { gl_Position = vec4(at, 0., 1.); }`;

// Distances are in dog units, 165 to a metre. m is the distance from the camera in metres.
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size, anchor;
uniform float zoom, horizon, focal, cameraHeight, cameraX, blur, finish;
uniform sampler2D sand, grass;
out vec4 colour;

vec3 smear(sampler2D t, vec2 at, float scale, vec2 dx, vec2 dy) {
  vec3 sum = vec3(0.);
  for (int i = 0; i < 10; i++) {
    vec2 p = vec2(at.x + (float(i) / 9. - .5) * blur, at.y);
    sum += textureGrad(t, p / scale, dx / scale, dy / scale).rgb;
  }
  return sum / 10.;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  p = anchor + (p - anchor) / zoom;
  float down = p.y - horizon;
  if (down < .5) { colour = vec4(0.); return; }
  float k = down / cameraHeight;
  vec2 at = vec2(cameraX + (p.x - size.x * .5) / k, focal / k);
  vec2 dx = dFdx(at), dy = dFdy(at);
  float m = at.y / 165., soft = max(fwidth(m), .004);

  // sand: fine grain, broad patches that hide the repeat, and the drag marks of the harrow
  vec3 track = smear(sand, at, 430., dx, dy);
  float patches = textureGrad(sand, at.yx / 2900., dx.yx / 2900., dy.yx / 2900.).g;
  float drag = textureGrad(sand, vec2(at.x / 16000., at.y / 330.), dx / vec2(16000., 330.), dy / vec2(16000., 330.)).g;
  track *= (.72 + .60 * patches) * (.66 + .74 * drag);
  track *= vec3(1.05, 1.0, .94) * (1. + .07 * sin(at.x / 165. * .21) + .05 * sin(at.x / 165. * .083 + 1.));
  track *= mix(.66, 1.08, smoothstep(6.8, 9.6, m)) * mix(1., .80, smoothstep(12.9, 13.95, m));

  // the line, worn by feet
  float edge = fwidth(at.x) + blur * .5 + .5;
  float line = smoothstep(7. + edge, 7. - edge * .2, abs(at.x - finish)) * step(m, 13.95);
  track = mix(track, vec3(.93, .92, .88) * (.75 + .4 * patches), line * .86);

  vec3 turf = smear(grass, at, 400., dx, dy);
  float mown = smoothstep(-.12, .12, sin(at.x / 165. * .78 + m * .35));
  turf *= mix(.72, 1.04, mown) * mix(1.15, .62, smoothstep(14., 46., m));

  vec3 c = mix(track, turf, smoothstep(13.98 - soft, 13.98 + soft, m));
  c = mix(c, track * .74, smoothstep(71. - soft, 71. + soft, m));
  c = mix(c, vec3(.105, .115, .145), smoothstep(78.5 - soft, 78.5 + soft, m));
  c = mix(c, vec3(.13, .16, .25), clamp((m - 12.) / 170., 0., .45)); // evening haze
  colour = vec4(c, 1.);
}`;

/** Returns null where WebGL 2 is missing. `draw` gives back a canvas to copy from straight away. */
export function createGround(images: { sand: ImageBitmap; grass: ImageBitmap }) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!gl) return null;

  const program = gl.createProgram()!;
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) console.warn('Ground shader:', gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const at = gl.getAttribLocation(program, 'at');
  gl.enableVertexAttribArray(at);
  gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const u = {
    size: uniform('size'), anchor: uniform('anchor'), zoom: uniform('zoom'), horizon: uniform('horizon'),
    focal: uniform('focal'), cameraHeight: uniform('cameraHeight'), cameraX: uniform('cameraX'),
    blur: uniform('blur'), finish: uniform('finish'),
  };
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
  [images.sand, images.grass].forEach((image, i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    gl.uniform1i(uniform(i === 0 ? 'sand' : 'grass'), i);
  });

  return {
    draw(v: GroundView) {
      if (gl.isContextLost()) return null;
      if (canvas.width !== v.width) canvas.width = v.width;
      if (canvas.height !== v.height) canvas.height = v.height;
      gl.viewport(0, 0, v.width, v.height);
      gl.uniform2f(u.size, v.width, v.height);
      gl.uniform2f(u.anchor, v.anchorX, v.anchorY);
      gl.uniform1f(u.zoom, v.zoom);
      gl.uniform1f(u.horizon, v.horizon);
      gl.uniform1f(u.focal, v.focal);
      gl.uniform1f(u.cameraHeight, v.cameraHeight);
      gl.uniform1f(u.cameraX, v.cameraX);
      gl.uniform1f(u.blur, v.blur);
      gl.uniform1f(u.finish, v.finish);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return canvas;
    },
    /** The browser took the graphics card back. A new ground has to be made. */
    lost: () => gl.isContextLost(),
  };
}
export type Ground = NonNullable<ReturnType<typeof createGround>>;
