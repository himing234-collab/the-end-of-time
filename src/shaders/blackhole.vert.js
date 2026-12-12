export const blackholeVert = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vScreen;

  void main() {
    vUv = uv;
    vScreen = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

