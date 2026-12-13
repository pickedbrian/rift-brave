// 在色调映射后处理边缘；冲击波只折射场景，不影响界面和数字。
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const vertexShader = `
  varying vec2 st;
  void main() {
    st=uv;
    gl_Position=vec4(position.xy,0.,1.);
  }`;
const fragmentShader = `
  uniform sampler2D tDiffuse;
  uniform vec4 pulse;
  uniform vec3 tint;
  varying vec2 st;
  float luma(vec3 rgb) { return dot(rgb,vec3(.24,.66,.10)); }

  void main() {
    vec2 res=vec2(textureSize(tDiffuse,0));
    vec2 texel=1./res;
    vec2 uv=st;
    float gain=pulse.w, wave=0., shade=0.;
    if (gain>.001) {
      vec2 d=(uv-pulse.xy)*res/res.y;
      float radius=length(d);
      float offset=radius-(.036+.31*pulse.z);
      float band=1.-smoothstep(.0,.044+.038*pulse.z,abs(offset));
      wave=band*gain;
      uv-=d/max(radius,.01)*wave*.0064*res.y*texel;
      shade=gain*smoothstep(.10,.59,radius);
    }
    vec3 midColor=texture2D(tDiffuse,uv).rgb;
    vec3 n=texture2D(tDiffuse,uv+vec2(0.,texel.y)).rgb;
    vec3 s=texture2D(tDiffuse,uv-vec2(0.,texel.y)).rgb;
    vec3 w=texture2D(tDiffuse,uv-vec2(texel.x,0.)).rgb;
    vec3 e=texture2D(tDiffuse,uv+vec2(texel.x,0.)).rgb;
    vec4 values=vec4(luma(n),luma(s),luma(w),luma(e));
    float lo=min(min(values.x,values.y),min(values.z,values.w));
    float hi=max(max(values.x,values.y),max(values.z,values.w));
    float contrast=hi-lo;
    vec3 avg=(n+s+w+e)*.25;
    vec3 col=midColor+clamp((midColor-avg)*.28,vec3(-.022),vec3(.022));
    if (contrast>max(.068,hi*.16)) {
      // 只沿高反差边缘的切线取样，保留细光丝和金属刻线。
      vec2 tangent=vec2(values.y-values.x,values.w-values.z);
      tangent*=.86*texel/max(length(tangent),.0001);
      vec3 edge=.5*(texture2D(tDiffuse,uv+tangent).rgb+texture2D(tDiffuse,uv-tangent).rgb);
      float blend=smoothstep(.06,.31,contrast);
      col=mix(midColor,edge,.63*blend);
    }
    float y=luma(col);
    col=mix(vec3(y),col,1.045);
    col+=vec3(-.008,.002,.014)*(1.-smoothstep(.11,.49,y));
    col*=1.-.19*shade;
    col+=wave*tint*.075;
    gl_FragColor=vec4(clamp(col,0.,1.),1.);
  }`;

export class FinishPass extends ShaderPass {
  constructor() {
    super({name:'CombatFinish',vertexShader,fragmentShader,uniforms:{
      tDiffuse:{value:null},pulse:{value:new THREE.Vector4(0,0,0,0)},tint:{value:new THREE.Color()},
    }});
    this.point=new THREE.Vector3();
  }
  focus(camera,hit,reduce) {
    const pulse=this.uniforms.pulse.value;
    pulse.w=0;
    if (!hit || hit.power<.67 || reduce || hit.age>.19) return;
    const p=this.point.set(hit.x,hit.y,hit.z).project(camera);
    if (p.z < -1 || p.z > 1 || Math.abs(p.x)>1 || Math.abs(p.y)>1) return;
    const age=hit.age/.19;
    pulse.set(.5+.5*p.x,.5+.5*p.y,1-(1-age)**2,(hit.power-.42)*1.26*(1-age)**2);
    this.uniforms.tint.value.setHex(hit.type==='break' ? 0xffc047 : hit.blood || hit.enemy ? 0xff533a : 0x75dfff);
  }
}
