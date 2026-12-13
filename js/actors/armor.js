// 在领主模型的局部空间里保留最近两道斩痕。由装甲表面着色，不生成悬浮的贴片。
import * as THREE from 'three';
import { characterRim } from '../core/assets.js';

const marks = `
  for (int i=0; i<2; ++i) {
    vec4 origin = cutOrigin[i];
    if (origin.w <= 0.) continue;
    vec4 stroke = cutStroke[i];
    vec3 offset = vArmorPos - origin.xyz;
    vec2 radial = normalize(origin.xz);
    vec2 plane = vec2(dot(offset.xz,vec2(-radial.y,radial.x)), offset.y);
    float along = dot(plane, stroke.xy)/stroke.z;
    float across = dot(plane, vec2(-stroke.y,stroke.x));
    float aa = clamp(fwidth(across)*.65, .004, .046);
    float taper = 1.-smoothstep(.04,1.,abs(along));
    float depthMask = 1.-smoothstep(.42,1.46,abs(dot(offset.xz,radial)));
    float width = (.009+.022*origin.w)*taper;
    float d = abs(across + .009*sin(along*17.) + .004*sin(along*47.));
    float core = 1.-smoothstep(width,width+aa,d);
    float heat = exp(-13.*d)*origin.w;
    vec3 edge = mix(vec3(.065,.55,1.5),vec3(1.75,.073,.016),stroke.w);
    float strength = taper*depthMask*origin.w*(.32+.68*smoothstep(.1,.46,metalnessFactor));
    outgoingLight += strength*(edge*(heat+.74*core)+vec3(1.55,1.13,.86)*core*origin.w);
  }
`;

export class ArmorMarks {
  constructor(inst) {
    this.model = inst.model;
    this.inverse = new THREE.Matrix4();
    this.origins = [new THREE.Vector4(0,0,0,0), new THREE.Vector4(0,0,0,0)];
    this.strokes = [new THREE.Vector4(), new THREE.Vector4()];
    this.index = 0;
    for (const {m} of inst.mats) {
      if (!m.isMeshStandardMaterial || m.name === 'B_Horn') continue;
      m.onBeforeCompile = shader => {
        characterRim(shader);
        shader.uniforms.armorSpace = {value:this.inverse};
        shader.uniforms.cutOrigin = {value:this.origins};
        shader.uniforms.cutStroke = {value:this.strokes};
        shader.vertexShader = 'varying vec3 vArmorPos; uniform mat4 armorSpace;\n' +
          shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
            vArmorPos=(armorSpace*modelMatrix*vec4(transformed,1.)).xyz;`);
        shader.fragmentShader = 'varying vec3 vArmorPos; uniform vec4 cutOrigin[2], cutStroke[2];\n' +
          shader.fragmentShader.replace('#include <opaque_fragment>', marks+'\n#include <opaque_fragment>');
      };
    }
  }
  clear() {
    for (const p of this.origins) p.w=0;
  }
  update(dt) {
    this.model.updateWorldMatrix(true,false);
    this.inverse.copy(this.model.matrixWorld).invert();
    for (const p of this.origins) p.w=Math.max(0,p.w-dt*2.28);
  }
  cut({x,y,z,power,angle,blood}) {
    const i = this.index;
    this.index = 1-i;
    const p = this.origins[i].set(x,y,z,1).applyMatrix4(this.inverse);
    p.w = Math.min(1,.61+.59*power);
    this.strokes[i].set(-Math.cos(angle),Math.sin(angle),.83+power*1.11,blood ? 1 : 0);
  }
}
