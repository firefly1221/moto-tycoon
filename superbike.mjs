import * as THREE from './three/three.module.js';

// +Z is forward. One chassis for the showroom and the track. The circuit
// uses fewer radial segments and omits hardware smaller than a screen pixel.
export function buildSuperbike(color, display = false) {
  const root = new THREE.Group();
  const kit = new THREE.Group(), elite = new THREE.Group(), gp = new THREE.Group();
  const segments = display ? 48 : 12;
  const material = (color, metalness = .28, roughness = .28) =>
    new THREE.MeshStandardMaterial({ color, metalness, roughness });
  const paint = material(color), white = material('#fff6e7'), ink = material('#16203c');
  const rubber = material('#10121c', .03, .72), seat = material('#24263b', .03, .72);
  const gold = material('#ffb532', .65, .29), alloy = material('#b4c5d6', .65, .29);
  const blue = material('#29cdff'), glass = material('#183153', .57, .15);
  const lamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: '#9df6ff', emissiveIntensity: 1.35 });
  function part(geometry, mat, x, y, z, target = root) {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = !display && mat === paint;
    mesh.receiveShadow = true;
    target.add(mesh);
    return mesh;
  }
  function oval(mat, x, y, z, w, h, d, target) {
    const mesh = part(new THREE.SphereGeometry(1, display ? 32 : 10, display ? 18 : 6), mat, x, y, z, target);
    mesh.scale.set(w, h, d);
    return mesh;
  }
  const up = new THREE.Vector3(0, 1, 0);
  function tube(mat, a, b, radius, target, tip = radius) {
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
    const mid = from.clone().lerp(to, .5);
    const mesh = part(new THREE.CylinderGeometry(tip, radius, from.distanceTo(to), display ? 16 : 6),
      mat, mid.x, mid.y, mid.z, target);
    mesh.quaternion.setFromUnitVectors(up, to.sub(from).normalize());
    return mesh;
  }
  // Rounded hexagonal sections from the tail toward the nose.
  function cowl(mat, sections, target) {
    const verts = [], faces = [];
    const ring = [[-.68,0],[.68,0],[1,.32],[.96,.72],[.56,1],[-.56,1],[-.96,.72],[-1,.32]];
    for (const [z, w, low, high] of sections) {
      const start = verts.length / 3;
      for (const [x,y] of ring) verts.push(x*w, low+y*(high-low), z);
      if (start) for (let j=0; j<8; j++) {
        const a = start + j, b = start + (j+1)%8;
        faces.push(a-8,b-8,a, a,b-8,b);
      }
    }
    const end = verts.length/3 - 8;
    for (let j=1; j<7; j++) faces.push(0,j+1,j, end,end+j,end+j+1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
    geo.setIndex(faces);
    geo.computeVertexNormals();
    part(geo,mat,0,0,0,target);
  }
  for (const front of [true,false]) {
    const z = front ? .155 : -.151, r = front ? .066 : .072;
    const width = front ? .018 : .024;
    function ring(mat, radius, thickness, x, target) {
      const mesh = part(new THREE.TorusGeometry(radius,thickness,display ? 16 : 6,segments),mat,x,r,z,target);
      mesh.rotation.y = Math.PI/2;
      return mesh;
    }
    ring(rubber,r-.015,.015,0).scale.z = width/.015;
    ring(ink,r-.030,.006,0).scale.z = width/.006;
    tube(alloy,[-width-.01,r,z],[width+.01,r,z],.011);
    for (const side of [-1,1]) {
      ring(paint,r-.029,.002,side*width);
      ring(gold,r-.030,.003,side*(width+.001),gp);
      if (!display) continue;
      const dx = side * (width+.002);
      ring(alloy,.026,.0035,dx).scale.z=.45;
      for (let n=0; n<7; n++) {
        const a = n * Math.PI*2/7;
        tube(ink,[0,r,z],[side*.01,r+Math.sin(a)*(r-.03),z+Math.cos(a)*(r-.03)],.004);
        tube(alloy,[dx,r,z],[dx,r+.024*Math.sin(a+.25),z+.024*Math.cos(a+.25)],.0019);
      }
      oval(gold,dx,r+.012,z-.021,.005,.011,.006);
    }
  }
  // Tank, undertray, race seat, swept tail and tinted double-bubble screen.
  oval(paint,0,.151,.013,.057,.048,.070);
  oval(ink,0,.093,-.016,.057,.055,.067);
  cowl(paint,[[-.212,.018,.161,.169],[-.169,.046,.138,.172],[-.084,.045,.113,.142],[-.041,.04,.105,.133]]);
  oval(seat,0,.14,-.089,.044,.011,.064);
  cowl(ink,[[-.068,.04,.037,.082],[.042,.064,.028,.102],[.093,.045,.045,.079]]);
  cowl(paint,[[-.042,.039,.066,.11],[.058,.07,.045,.153],[.093,.076,.094,.177],
    [.126,.071,.143,.193],[.177,.06,.145,.181],[.209,.022,.143,.156]]);
  cowl(glass,[[.076,.037,.169,.215],[.115,.047,.173,.211],[.153,.041,.17,.188],[.17,.03,.17,.179]]);
  cowl(white,[[.163,.017,.18,.188],[.181,.016,.161,.18],[.21,.008,.15,.157]]);
  tube(ink,[-.087,.178,.08],[.087,.178,.08],.005);
  if (display) {
    oval(alloy,0,.198,.008,.016,.002,.018);
    const fender = part(new THREE.TorusGeometry(.072,.004,8,40,2.2),paint,0,.066,.155);
    fender.rotation.set(0,Math.PI/2,.53,'YXZ');
    fender.scale.z=4.8;
  }
  for (const s of [-1,1]) {
    const rod = (mat,a,b,r,target,tip) => tube(mat,[s*a[0],a[1],a[2]],[s*b[0],b[1],b[2]],r,target,tip);
    rod(gold,[.03,.066,.155],[.037,.174,.099],.008);
    rod(alloy,[.029,.066,.155],[.03,.105,.136],.006);
    rod(ink,[.034,.072,-.151],[.045,.092,-.02],.012);
    rod(ink,[.04,.13,-.112],[.049,.083,-.036],.006);
    rod(white,[.049,.157,-.165],[.044,.129,-.096],.004);
    // Scissor stripes and wing mirrors.
    rod(white,[.066,.089,.035],[.076,.149,.105],.002,root,.011);
    rod(blue,[.063,.071,.028],[.075,.129,.104],.002,root,.007);
    rod(ink,[.036,.18,.143],[.083,.207,.121],.003);
    oval(ink,s*.084,.207,.121,.013,.007,.01);
    const eye = oval(lamp,s*.036,.158,.19,.025,.005,.006);
    eye.rotation.set(0,s*.53,s*.31,'YXZ');
    rod(ink,[.068,.145,.132],[.103,.145,.117],.008,kit,.004);
    rod(paint,[.065,.156,.129],[.105,.148,.115],.008,kit,.003);
    rod(gold,[.068,.14,.111],[.109,.134,.1],.006,gp,.003);
    rod(alloy,[.04,.051,-.018],[.059,.078,-.106],.008);
    const sideKit = s === 1 ? root : kit;
    rod(ink,[.059,.078,-.106],[.062,.105,-.185],.014,sideKit,.018);
    rod(alloy,[.062,.104,-.182],[.062,.107,-.19],.019,sideKit);
    rod(rubber,[.062,.107,-.19],[.062,.108,-.193],.013,sideKit);
    if (display) {
      oval(alloy,.053*s,.089,-.026,.008,.027,.027);
      oval(ink,.058*s,.089,-.026,.004,.018,.018);
      rod(ink,[.05,.09,-.06],[.077,.09,-.06],.004);
      rod(seat,[.071,.178,.08],[.09,.178,.08],.007);
      for (let j=0; j<3; j++) rod(ink,[.067,.105+j*.009,.047],[.071,.118+j*.009,.058],.002);
    } else {
      rod(seat,[.034,.195,-.006],[.071,.158,.02],.015);
      rod(paint,[.071,.158,.02],[.072,.18,.079],.013);
      rod(paint,[.027,.157,-.096],[.063,.102,-.009],.021);
      rod(ink,[.063,.102,-.009],[.056,.081,-.098],.017);
    }
  }
  if (!display) {
    oval(paint,0,.197,-.04,.054,.042,.097).rotation.x=-.45;
    oval(white,0,.243,.042,.051,.052,.056);
    oval(ink,0,.218,.036,.049,.028,.053);
    for (const s of [-1,1]) {
      oval(white,s*.038,.208,-.026,.019,.019,.044).rotation.x=-.46;
      oval(blue,s*.048,.195,-.019,.012,.012,.039).rotation.x=-.47;
    }
    oval(paint,0,.243,.042,.026,.054,.059);
    oval(glass,0,.237,.067,.048,.029,.042);
  }
  cowl(gold,[[-.215,.02,.171,.174],[-.169,.033,.17,.178],[-.132,.018,.157,.161]],gp);
  // Final works kit adds a raised gold seat cowl and aero blades.
  cowl(paint,[[-.214,.031,.17,.19],[-.166,.045,.165,.195],[-.126,.024,.155,.16]],elite);
  cowl(gold,[[-.218,.018,.184,.194],[-.167,.02,.19,.198],[-.125,.01,.157,.165]],elite);
  for (const s of [-1,1]) {
    tube(gold,[s*.069,.1,.075],[s*.078,.159,.121],.004,elite,.009);
    tube(ink,[s*.101,.14,.115],[s*.104,.169,.097],.006,elite,.003);
    tube(gold,[s*.029,.203,.111],[s*.012,.18,.174],.003,elite);
  }
  return { root, kit, gp, elite };
}

export function setBikeLevel(parts, level) {
  parts.kit.visible = level >= 1;
  parts.gp.visible = level >= 2;
  parts.elite.visible = level >= 3;
}

// A single on-demand canvas, reused across visits. No background render loop.
export function createShowroom(canvas, colors) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.setSize(600, 300, false);
  const studio = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(27, 2, .01, 5);
  camera.position.set(0,.289,.66);
  camera.lookAt(0,.116,0);
  studio.add(new THREE.HemisphereLight(0xfffaff, 0xaba1ff, 1.7));
  for (const [x,y,z,tint,strength] of [[3,4,4,0xffeee1,2.5],[-3,2,1,0xa5eaff,2],[0,3,-3,0xffc480,3]]) {
    const key = new THREE.DirectionalLight(tint,strength);
    key.position.set(x,y,z);
    studio.add(key);
  }
  const stage = new THREE.Mesh(new THREE.CylinderGeometry(.32,.323,.021,96),
    new THREE.MeshStandardMaterial({color: '#352d69'}));
  stage.position.y = -.011;
  studio.add(stage);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(.31,.003,6,100),new THREE.MeshBasicMaterial({color:'#54edff'}));
  rim.rotation.x=Math.PI/2;
  studio.add(rim);
  const display = new THREE.Group();
  studio.add(display);
  const cache = new Map();
  // Soft contact patches move with the bike without a second shadow map.
  const patches = new THREE.Group();
  const shade = document.createElement('canvas');
  shade.width = shade.height = 64;
  const pen = shade.getContext('2d');
  const gradient = pen.createRadialGradient(32,32,0,32,32,32);
  gradient.addColorStop(0,'rgba(6,3,19,.95)');
  gradient.addColorStop(1,'rgba(6,3,19,0)');
  pen.fillStyle = gradient;
  pen.fillRect(0,0,64,64);
  const contact = new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(shade),transparent:true,depthWrite:false});
  for (const z of [0,-.151,.155]) {
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(z ? .15 : .3, z ? .19 : .58),contact);
    patch.rotation.x = -Math.PI/2;
    patch.position.set(0,.0002,z);
    patches.add(patch);
  }
  let drag;
  function draw() { renderer.render(studio,camera); }
  function show(team, spec) {
    if (!cache.has(team)) cache.set(team,buildSuperbike(colors[team],true));
    const current = cache.get(team);
    display.clear();
    display.add(patches,...Object.values(current));
    setBikeLevel(current,spec);
    draw();
  }
  display.rotation.y = 1.09;
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    drag = { start: e.clientX, angle: display.rotation.y };
  });
  canvas.addEventListener('lostpointercapture', () => { drag = undefined; });
  canvas.addEventListener('pointermove', e => {
    if (drag && canvas.hasPointerCapture(e.pointerId)) {
      display.rotation.y = drag.angle + (e.clientX - drag.start) * .016;
      draw();
    }
  });
  canvas.addEventListener('keydown', e => {
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    display.rotation.y += e.key === 'ArrowLeft' ? -.23 : .23;
    draw();
  });
  canvas.addEventListener('webglcontextrestored', draw);
  return show;
}
