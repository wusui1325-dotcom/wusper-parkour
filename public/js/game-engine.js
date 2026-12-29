// Wusper Parkour - 3D Three.js Subway Surfers Engine (v2 Deep Overhaul)
// Features:
//  - Exact UV-to-world track & wall lock (zero ground sliding)
//  - Seamless ramp-to-roof transitions, coyote time (100ms), input buffering (150ms)
//  - Rounded articulated characters with real 360-degree parkour somersault roll & dust FX
//  - Multi-part detailed trains (corrugated roof, bogies, headlights, properly tiled sides)
//  - Textured sunlit city facades, layered foliage trees, station gantries & horizon skyline
//  - Recognizable 3D power-up models (Jetpack, Horseshoe Magnet, Spring Sneakers, 2x Star)
//  - Obstacle-aware AI racers that actually dodge trains, jump hurdles, roll & climb ramps

window.CHARACTERS = [
  {
    id: 'kai',
    name: '阿凱 Kai',
    desc: '熱血街頭跑者，反應敏捷均衡',
    avatar: 'assets/char-kai.png',
    cost: 0,
    colors: { cap: 0xe53935, shirt: 0x169fb0, pants: 0x2d3a4b, shoes: 0xffffff, accent: 0xffb300, skin: 0xf4c29f, hair: 0x4a2c1a },
  },
  {
    id: 'mei',
    name: '小梅 Mei',
    desc: '鐵道塗鴉客，輕盈俐落',
    avatar: 'assets/char-mei.jpg',
    cost: 150,
    colors: { cap: 0xffc107, shirt: 0x3b6ea5, pants: 0x263238, shoes: 0xff7043, accent: 0xffffff, skin: 0xf7cbb0, hair: 0x3b2314 },
  },
  {
    id: 'leo',
    name: '里歐 Leo',
    desc: '反戴帽滑板好手，節奏感十足',
    avatar: 'assets/char-leo.jpg',
    cost: 350,
    colors: { cap: 0x2e7d32, shirt: 0xef6c00, pants: 0x37474f, shoes: 0xfff8e1, accent: 0xffe082, skin: 0xf3be98, hair: 0x5d3a1a },
  },
  {
    id: 'hana',
    name: '花奈 Hana',
    desc: '陽光田徑少女，衝刺爆發力強',
    avatar: 'assets/char-hana.jpg',
    cost: 600,
    colors: { cap: 0xffffff, shirt: 0xf0625d, pants: 0x2c3e50, shoes: 0xffd54f, accent: 0xffffff, skin: 0xf8d0b6, hair: 0x5c3620 },
  },
];

window.ParkourEngine = (function () {
  const LANE_X = [-3.15, 0, 3.15];
  const TRAIN_HEIGHT = 3.35;
  const TRAIN_WIDTH = 2.68;
  const GRAVITY = 52;
  const TRACK_TILE_METERS = 5.0;
  const TRACK_PLANE_LEN = 160; // 160 / 5 = 32 exact tiles!

  let sharedTextures = null;
  function getTextures() {
    if (sharedTextures) return sharedTextures;
    const loader = new THREE.TextureLoader();
    const loadTex = (path, rx = 1, ry = 1) => {
      const t = loader.load(path);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.anisotropy = 4;
      t.encoding = THREE.sRGBEncoding;
      return t;
    };
    sharedTextures = {
      track: loadTex('assets/track-ground.jpg', 1, TRACK_PLANE_LEN / TRACK_TILE_METERS),
      brick: loadTex('assets/brick-wall.jpg', TRACK_PLANE_LEN / 5.0, 1),
      trainRed: loadTex('assets/train-red-side.jpg', 2, 1),
      trainBlue: loadTex('assets/train-blue-side.jpg', 2, 1),
      trainFront: loadTex('assets/train-front.jpg', 1, 1),
      trainRoof: loadTex('assets/train-roof.jpg', 1, 3),
      barrier: loadTex('assets/barrier-stripe.jpg', 2, 1),
      ramp: loadTex('assets/ramp-wood.jpg', 1, 2),
      building1: loadTex('assets/building-facade-1.jpg', 2, 2),
      building2: loadTex('assets/building-facade-2.jpg', 2, 2),
    };
    return sharedTextures;
  }

  function makeNameSprite(text, bgColor = '#1f2a37') {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.roundRect(10, 10, 236, 44, 18);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 12), 128, 33);
    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(2.3, 0.58, 1);
    return sp;
  }

  // Stylized articulated 3D runner with rounded cylinders/spheres, face, backpack, sneakers
  function buildRunnerMesh(charId, labelText = null) {
    const def = window.CHARACTERS.find((c) => c.id === charId) || window.CHARACTERS[0];
    const col = def.colors;
    const group = new THREE.Group();

    const matSkin = new THREE.MeshStandardMaterial({ color: col.skin, roughness: 0.72 });
    const matShirt = new THREE.MeshStandardMaterial({ color: col.shirt, roughness: 0.65 });
    const matPants = new THREE.MeshStandardMaterial({ color: col.pants, roughness: 0.75 });
    const matCap = new THREE.MeshStandardMaterial({ color: col.cap, roughness: 0.55 });
    const matShoe = new THREE.MeshStandardMaterial({ color: col.shoes, roughness: 0.5 });
    const matAccent = new THREE.MeshStandardMaterial({ color: col.accent, roughness: 0.5 });
    const matHair = new THREE.MeshStandardMaterial({ color: col.hair, roughness: 0.7 });
    const matEye = new THREE.MeshBasicMaterial({ color: 0x1b1b1b });

    const bodyRoot = new THREE.Group();
    bodyRoot.position.y = 1.0; // Pivot at center-of-mass for clean 360 somersault roll!
    group.add(bodyRoot);

    const inner = new THREE.Group();
    inner.position.y = -1.0;
    bodyRoot.add(inner);

    // Rounded Torso (hoodie)
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.72, 12), matShirt);
    torso.position.y = 1.12;
    torso.castShadow = true;
    inner.add(torso);

    // Shoulders & hips caps
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), matShirt);
    shoulder.scale.set(1.15, 0.65, 0.85);
    shoulder.position.y = 1.44;
    inner.add(shoulder);

    const hips = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), matPants);
    hips.scale.set(1.05, 0.6, 0.85);
    hips.position.y = 0.76;
    inner.add(hips);

    // Backpack with straps
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.22), matAccent);
    pack.position.set(0, 1.15, 0.28);
    pack.castShadow = true;
    inner.add(pack);

    // Head (sphere)
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.29, 14, 12), matSkin);
    head.position.y = 1.82;
    head.castShadow = true;
    inner.add(head);

    // Eyes (facing -Z forward, visible from front/side & multiplayer peers)
    const eyeGeo = new THREE.SphereGeometry(0.036, 8, 8);
    const eyeL = new THREE.Mesh(eyeGeo, matEye);
    eyeL.position.set(-0.1, 1.85, -0.26);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.1;
    inner.add(eyeL, eyeR);

    // Hair tuft
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), matHair);
    hair.position.set(0, 1.85, 0.03);
    inner.add(hair);

    // Cap / Beanie / Visor
    const capDome = new THREE.Mesh(new THREE.SphereGeometry(0.31, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), matCap);
    capDome.position.set(0, 1.9, 0);
    inner.add(capDome);

    if (charId !== 'mei') {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.05, 10), matCap);
      brim.scale.set(1.0, 1.0, 0.8);
      brim.position.set(0, 1.93, charId === 'leo' ? 0.26 : -0.26);
      inner.add(brim);
    }

    // Articulated rounded limbs
    const makeLimb = (radius, len, upperMat, lowerMat, x, y, addShoe = false) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      const upper = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.9, len * 0.55, 10), upperMat);
      upper.position.y = -len * 0.27;
      upper.castShadow = true;
      const lower = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.88, radius * 0.8, len * 0.45, 10), lowerMat);
      lower.position.y = -len * 0.75;
      lower.castShadow = true;
      pivot.add(upper, lower);

      if (addShoe) {
        const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.42), matShoe);
        shoe.position.set(0, -len - 0.04, -0.07);
        shoe.castShadow = true;
        const sole = new THREE.Mesh(
          new THREE.BoxGeometry(0.26, 0.06, 0.44),
          new THREE.MeshStandardMaterial({ color: 0x263238 })
        );
        sole.position.set(0, -len - 0.11, -0.07);
        pivot.add(shoe, sole);
      } else {
        const hand = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.95, 8, 8), matSkin);
        hand.position.y = -len;
        pivot.add(hand);
      }
      inner.add(pivot);
      return pivot;
    };

    const armL = makeLimb(0.095, 0.62, matShirt, matShirt, -0.39, 1.44, false);
    const armR = makeLimb(0.095, 0.62, matShirt, matShirt, 0.39, 1.44, false);
    const legL = makeLimb(0.115, 0.68, matPants, matPants, -0.17, 0.76, true);
    const legR = makeLimb(0.115, 0.68, matPants, matPants, 0.17, 0.76, true);

    // Super Sneaker Springs (shown when sneakers power-up active)
    const springMat = new THREE.MeshStandardMaterial({ color: 0xffca28, metalness: 0.4, roughness: 0.3 });
    const springL = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.22, 8), springMat);
    springL.position.set(0, -0.84, -0.04);
    springL.visible = false;
    legL.add(springL);
    const springR = springL.clone();
    springR.visible = false;
    legR.add(springR);

    // Hoverboard underfoot
    const hoverboard = new THREE.Group();
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.1, 1.85),
      new THREE.MeshStandardMaterial({ color: 0xffb300, roughness: 0.4 })
    );
    const nose = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.38, 0.1, 12),
      new THREE.MeshStandardMaterial({ color: 0xe53935, roughness: 0.4 })
    );
    nose.position.z = -0.92;
    const tail = nose.clone();
    tail.position.z = 0.92;
    hoverboard.add(deck, nose, tail);
    hoverboard.position.y = 0.14;
    hoverboard.visible = false;
    group.add(hoverboard);

    // Paint-Can Jetpack on back
    const jetpack = new THREE.Group();
    const tankGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.52, 12);
    const tankL = new THREE.Mesh(tankGeo, new THREE.MeshStandardMaterial({ color: 0xe53935, roughness: 0.35 }));
    tankL.position.set(-0.16, 1.18, 0.36);
    const tankR = new THREE.Mesh(tankGeo, new THREE.MeshStandardMaterial({ color: 0xffca28, roughness: 0.35 }));
    tankR.position.set(0.16, 1.18, 0.36);
    const nozGeo = new THREE.ConeGeometry(0.11, 0.18, 10);
    const nozL = new THREE.Mesh(nozGeo, new THREE.MeshStandardMaterial({ color: 0xb8860b, metalness: 0.5 }));
    nozL.position.set(-0.16, 0.86, 0.36);
    const nozR = nozL.clone();
    nozR.position.x = 0.16;
    jetpack.add(tankL, tankR, nozL, nozR);
    jetpack.visible = false;
    inner.add(jetpack);

    // Ground shadow blob
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.65, 18),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3 })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.05;
    group.add(shadow);

    let labelSprite = null;
    if (labelText) {
      labelSprite = makeNameSprite(labelText, '#1f2a37');
      labelSprite.position.set(0, 2.7, 0);
      group.add(labelSprite);
    }

    return {
      group,
      bodyRoot,
      inner,
      armL,
      armR,
      legL,
      legR,
      springL,
      springR,
      hoverboard,
      jetpack,
      shadow,
      labelSprite,
    };
  }

  function buildGuardMesh() {
    const group = new THREE.Group();
    const matUniform = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.7 });
    const matSkin = new THREE.MeshStandardMaterial({ color: 0xf1bfa0, roughness: 0.75 });
    const matDark = new THREE.MeshStandardMaterial({ color: 0x102033, roughness: 0.7 });

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.44, 0.86, 12), matUniform);
    torso.position.y = 1.12;
    torso.castShadow = true;
    group.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), matSkin);
    head.position.y = 1.82;
    group.add(head);

    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.31, 0.22, 12), matDark);
    cap.position.y = 2.08;
    group.add(cap);

    const legGeo = new THREE.CylinderGeometry(0.13, 0.11, 0.7, 10);
    const legL = new THREE.Mesh(legGeo, matDark);
    legL.position.set(-0.2, 0.36, 0);
    const legR = new THREE.Mesh(legGeo, matDark);
    legR.position.set(0.2, 0.36, 0);
    group.add(legL, legR);

    // Guard dog
    const dog = new THREE.Group();
    const dogMat = new THREE.MeshStandardMaterial({ color: 0x8d5524, roughness: 0.8 });
    const dogBody = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.78, 10), dogMat);
    dogBody.rotation.x = Math.PI / 2;
    dogBody.position.set(1.0, 0.46, -0.15);
    const dogHead = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), dogMat);
    dogHead.position.set(1.0, 0.68, -0.58);
    dog.add(dogBody, dogHead);
    group.add(dog);

    return { group, legL, legR, dog };
  }

  // Build recognizable 3D power-up pickups (NOT generic octahedrons!)
  function buildPowerupVisual(type) {
    const g = new THREE.Group();
    if (type === 'jetpack') {
      const t1 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.65, 10), new THREE.MeshStandardMaterial({ color: 0xe53935, roughness: 0.3 }));
      t1.position.x = -0.2;
      const t2 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.65, 10), new THREE.MeshStandardMaterial({ color: 0xffca28, roughness: 0.3 }));
      t2.position.x = 0.2;
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.18, 0.22), new THREE.MeshStandardMaterial({ color: 0x5d4037 }));
      g.add(t1, t2, strap);
    } else if (type === 'magnet') {
      const redMat = new THREE.MeshStandardMaterial({ color: 0xe53935, roughness: 0.3 });
      const silMat = new THREE.MeshStandardMaterial({ color: 0xdce4ec, metalness: 0.6, roughness: 0.25 });
      const arch = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.13, 10, 18, Math.PI), redMat);
      arch.rotation.z = Math.PI;
      arch.position.y = 0.05;
      const tipL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.24), silMat);
      tipL.position.set(-0.36, 0.18, 0);
      const tipR = tipL.clone();
      tipR.position.x = 0.36;
      g.add(arch, tipL, tipR);
    } else if (type === 'sneakers') {
      const grnMat = new THREE.MeshStandardMaterial({ color: 0x2e9e5b, roughness: 0.4 });
      const whtMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 0.72), grnMat);
      shoe.position.y = 0.12;
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.76), whtMat);
      sole.position.y = -0.06;
      const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.24, 10), new THREE.MeshStandardMaterial({ color: 0xffca28, metalness: 0.5 }));
      coil.position.y = -0.24;
      g.add(shoe, sole, coil);
    } else {
      // 2x Golden Star Medal
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.48, 0),
        new THREE.MeshStandardMaterial({ color: 0xffb300, metalness: 0.4, roughness: 0.25 })
      );
      star.scale.set(1, 1, 0.42);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.58, 0.08, 8, 20),
        new THREE.MeshStandardMaterial({ color: 0xe53935, roughness: 0.3 })
      );
      g.add(star, ring);
    }
    return g;
  }

  class Engine {
    constructor(container, options = {}) {
      this.container = container;
      this.charId = options.charId || 'kai';
      this.upgrades = options.upgrades || { jetpack: 0, magnet: 0, sneakers: 0, multiplier: 0 };
      this.mode = options.mode || 'solo';
      this.targetDistance = options.targetDistance || 1500;
      this.seed = options.seed || Math.floor(Math.random() * 999999) + 1;
      this.playerName = options.playerName || 'Runner';
      this.callbacks = options.callbacks || {};
      this.soundEnabled = options.soundEnabled !== false;

      this.running = false;
      this.paused = false;
      this.finished = false;
      this.dead = false;
      this.rafId = null;

      this.initScene();
      this.reset(this.seed);
    }

    initScene() {
      const w = this.container.clientWidth || 800;
      const h = this.container.clientHeight || 500;

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x63bff5);
      this.scene.fog = new THREE.Fog(0xb6e3fc, 58, 152);

      this.camera = new THREE.PerspectiveCamera(60, w / h, 0.1, 200);
      this.camera.position.set(0, 5.4, 9.2);

      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      this.renderer.setSize(w, h);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.outputEncoding = THREE.sRGBEncoding;

      this.container.innerHTML = '';
      this.container.appendChild(this.renderer.domElement);

      // Warm sunny daylight lighting
      const hemi = new THREE.HemisphereLight(0xe4f5ff, 0x9b8063, 0.9);
      this.scene.add(hemi);

      const sun = new THREE.DirectionalLight(0xfff7e2, 1.15);
      sun.position.set(24, 40, 18);
      sun.castShadow = true;
      sun.shadow.mapSize.width = 1024;
      sun.shadow.mapSize.height = 1024;
      sun.shadow.camera.near = 5;
      sun.shadow.camera.far = 115;
      sun.shadow.camera.left = -22;
      sun.shadow.camera.right = 22;
      sun.shadow.camera.top = 30;
      sun.shadow.camera.bottom = -25;
      this.scene.add(sun);

      this.textures = getTextures();
      this.buildEnvironment();

      this.worldGroup = new THREE.Group();
      this.scene.add(this.worldGroup);

      this.particles = [];
      this.particleGroup = new THREE.Group();
      this.scene.add(this.particleGroup);

      this.playerMesh = buildRunnerMesh(this.charId);
      this.scene.add(this.playerMesh.group);

      this.guardMesh = buildGuardMesh();
      this.guardMesh.group.position.set(0, 0, 3.8);
      this.scene.add(this.guardMesh.group);

      this.peers = new Map();
      this.aiRacers = [];
      this.finishArch = null;

      this.onResize = () => {
        if (!this.container || !this.renderer) return;
        const cw = this.container.clientWidth || 800;
        const ch = this.container.clientHeight || 500;
        this.camera.aspect = cw / ch;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(cw, ch);
      };
      window.addEventListener('resize', this.onResize);
    }

    buildEnvironment() {
      // Sun disc in the distance
      const sunDisc = new THREE.Mesh(
        new THREE.CircleGeometry(14, 24),
        new THREE.MeshBasicMaterial({ color: 0xfff5c0, fog: false })
      );
      sunDisc.position.set(38, 46, -155);
      this.scene.add(sunDisc);

      // Three parallel railway track strips (160m long, 32 tiles -> exact 5.0m/tile!)
      const trackGeo = new THREE.PlaneGeometry(3.15, TRACK_PLANE_LEN);
      for (let i = 0; i < 3; i++) {
        const mat = new THREE.MeshLambertMaterial({ map: this.textures.track });
        const strip = new THREE.Mesh(trackGeo, mat);
        strip.rotation.x = -Math.PI / 2;
        strip.position.set(LANE_X[i], 0, -64);
        strip.receiveShadow = true;
        this.scene.add(strip);
      }

      // Gravel shoulders & concrete sidewalks
      const curbMat = new THREE.MeshLambertMaterial({ color: 0xd8d0c0 });
      [-5.65, 5.65].forEach((x) => {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.36, TRACK_PLANE_LEN), curbMat);
        curb.position.set(x, 0.16, -64);
        curb.receiveShadow = true;
        this.scene.add(curb);
      });

      // Left & Right Brick Graffiti Retaining Walls (exact 5.0m/tile!)
      const wallMat = new THREE.MeshLambertMaterial({ map: this.textures.brick });
      const wallGeo = new THREE.BoxGeometry(0.8, 4.2, TRACK_PLANE_LEN);
      [-6.85, 6.85].forEach((x) => {
        const wall = new THREE.Mesh(wallGeo, wallMat);
        wall.position.set(x, 2.1, -64);
        wall.receiveShadow = true;
        this.scene.add(wall);
      });

      // Overhead catenary power wires along all 3 lanes
      const wireMat = new THREE.MeshBasicMaterial({ color: 0x455a64 });
      LANE_X.forEach((lx) => {
        const wire = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, TRACK_PLANE_LEN), wireMat);
        wire.position.set(lx, 8.2, -64);
        this.scene.add(wire);
      });

      // Fluffy daytime clouds
      const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.94, fog: false });
      this.clouds = [];
      for (let i = 0; i < 14; i++) {
        const cg = new THREE.Group();
        const c1 = new THREE.Mesh(new THREE.SphereGeometry(3.5, 10, 8), cloudMat);
        const c2 = new THREE.Mesh(new THREE.SphereGeometry(2.5, 10, 8), cloudMat);
        c2.position.set(2.8, -0.5, 0);
        const c3 = new THREE.Mesh(new THREE.SphereGeometry(2.3, 10, 8), cloudMat);
        c3.position.set(-2.6, -0.6, 0);
        cg.add(c1, c2, c3);
        cg.position.set((Math.random() - 0.5) * 105, 28 + Math.random() * 14, -25 - Math.random() * 125);
        this.scene.add(cg);
        this.clouds.push(cg);
      }

      // Scrolling sunlit urban buildings (using generated facade textures!), lush multi-cluster trees & station gantries
      this.scenery = [];
      const bMat1 = new THREE.MeshLambertMaterial({ map: this.textures.building1 });
      const bMat2 = new THREE.MeshLambertMaterial({ map: this.textures.building2 });
      const roofMat = new THREE.MeshLambertMaterial({ color: 0x7d4c34 });
      const leafMat1 = new THREE.MeshLambertMaterial({ color: 0x43a047 });
      const leafMat2 = new THREE.MeshLambertMaterial({ color: 0x66bb6a });
      const trunkMat = new THREE.MeshLambertMaterial({ color: 0x6d4c41 });

      for (let i = 0; i < 14; i++) {
        const z = -i * 14;
        [-1, 1].forEach((side) => {
          const prop = new THREE.Group();
          if (i % 3 !== 1) {
            const h = 9 + ((i * 5 + (side > 0 ? 3 : 0)) % 7);
            const mat = (i + (side > 0 ? 1 : 0)) % 2 === 0 ? bMat1 : bMat2;
            const bMesh = new THREE.Mesh(new THREE.BoxGeometry(7.2, h, 9.2), mat);
            bMesh.position.y = h / 2 + 1.8;
            prop.add(bMesh);
            const roof = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.55, 9.6), roofMat);
            roof.position.y = h + 2.05;
            prop.add(roof);
          } else {
            // Multi-cluster lush daytime street tree
            const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.46, 3.6, 8), trunkMat);
            trunk.position.y = 4.2;
            const c1 = new THREE.Mesh(new THREE.SphereGeometry(2.0, 10, 8), leafMat1);
            c1.position.set(0, 6.7, 0);
            const c2 = new THREE.Mesh(new THREE.SphereGeometry(1.45, 9, 8), leafMat2);
            c2.position.set(1.2, 6.1, 0.7);
            const c3 = new THREE.Mesh(new THREE.SphereGeometry(1.4, 9, 8), leafMat2);
            c3.position.set(-1.1, 6.2, -0.6);
            prop.add(trunk, c1, c2, c3);
          }
          prop.position.set(side * 11.4, 0, z);
          this.scene.add(prop);
          this.scenery.push(prop);
        });

        // Overhead steel rail gantry with green/amber signal lights every 2 slots
        if (i % 2 === 0) {
          const gantry = new THREE.Group();
          const poleMat = new THREE.MeshStandardMaterial({ color: 0x546e7a, roughness: 0.6 });
          const pL = new THREE.Mesh(new THREE.BoxGeometry(0.36, 8.6, 0.36), poleMat);
          pL.position.set(-6.15, 4.3, 0);
          const pR = pL.clone();
          pR.position.x = 6.15;
          const bar = new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.38, 0.38), poleMat);
          bar.position.set(0, 8.4, 0);
          gantry.add(pL, pR, bar);

          // Signal boxes
          [-3.15, 0, 3.15].forEach((lx) => {
            const box = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.72, 0.25), new THREE.MeshLambertMaterial({ color: 0x263238 }));
            box.position.set(lx, 7.85, 0.1);
            const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.14, 10), new THREE.MeshBasicMaterial({ color: 0x4caf50 }));
            lamp.position.set(lx, 7.85, 0.24);
            gantry.add(box, lamp);
          });

          gantry.position.set(0, 0, z);
          this.scene.add(gantry);
          this.scenery.push(gantry);
        }
      }
    }

    setCharacter(charId) {
      this.charId = charId;
      if (this.playerMesh) this.scene.remove(this.playerMesh.group);
      this.playerMesh = buildRunnerMesh(charId);
      this.scene.add(this.playerMesh.group);
    }

    clearWorld() {
      while (this.worldGroup.children.length > 0) {
        this.worldGroup.remove(this.worldGroup.children[0]);
      }
      while (this.particleGroup.children.length > 0) {
        this.particleGroup.remove(this.particleGroup.children[0]);
      }
      if (this.finishArch) {
        this.scene.remove(this.finishArch);
        this.finishArch = null;
      }
      for (const peer of this.peers.values()) {
        this.scene.remove(peer.mesh.group);
      }
      this.peers.clear();
      this.aiRacers = [];
      this.obstacles = [];
      this.coins = [];
      this.powerups = [];
      this.particles = [];
    }

    reset(seed = null) {
      this.clearWorld();
      if (seed !== null) this.seed = seed;
      this.rng = window.ParkourTrackGen.createRNG(this.seed);
      this.nextChunkIndex = 0;
      this.nextChunkZ = 18;

      this.distance = 0;
      this.score = 0;
      this.runCoins = 0;
      this.speed = 22;
      this.elapsedMs = 0;

      // Player physics + snappy input buffering & coyote time
      this.lane = 0;
      this.prevLane = 0;
      this.x = 0;
      this.y = 0;
      this.vy = 0;
      this.groundY = 0;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.rollBufferTimer = 0;
      this.rolling = false;
      this.rollTimer = 0;
      this.rollDuration = 0.56;
      this.landingSquash = 0;
      this.wasGrounded = true;

      this.stumbleTimer = 0;
      this.penaltyTimer = 0;
      this.invulnTimer = 0;
      this.runAnim = 0;
      this.camShake = 0;
      this.camRoll = 0;
      this.dustAcc = 0;

      this.timers = {
        jetpack: 0,
        magnet: 0,
        sneakers: 0,
        multiplier: 0,
        hoverboard: 0,
      };
      this.jetpackCoinAcc = 0;

      this.dead = false;
      this.finished = false;
      this.paused = false;

      for (let i = 0; i < 4; i++) {
        this.spawnNextChunk();
      }

      if (this.mode === 'race' || this.mode === 'ai') {
        this.buildFinishArch();
      }

      if (this.mode === 'ai') {
        const aiDefs = [
          { id: 'ai_1', name: '疾風小梅', charId: 'mei', basePace: 0.99 },
          { id: 'ai_2', name: '滑板里歐', charId: 'leo', basePace: 1.015 },
          { id: 'ai_3', name: '衝刺花奈', charId: 'hana', basePace: 1.03 },
        ].filter((a) => a.charId !== this.charId);
        while (aiDefs.length < 3) {
          aiDefs.push({ id: 'ai_k', name: '鐵道阿凱', charId: 'kai', basePace: 1.0 });
        }
        aiDefs.slice(0, 3).forEach((def, idx) => {
          const mesh = buildRunnerMesh(def.charId, def.name);
          this.scene.add(mesh.group);
          const lane = idx - 1;
          this.aiRacers.push({
            ...def,
            mesh,
            lane,
            x: LANE_X[lane + 1],
            y: 0,
            vy: 0,
            groundY: 0,
            rolling: false,
            rollTimer: 0,
            distance: 0,
            score: 0,
            alive: true,
            finished: false,
            finishTime: null,
            laneCd: 0,
          });
        });
      }

      this.playerMesh.group.position.set(0, 0, 0);
      this.guardMesh.group.position.set(0, 0, 3.6);
      this.renderer.render(this.scene, this.camera);
    }

    buildFinishArch() {
      const g = new THREE.Group();
      const postMat = new THREE.MeshStandardMaterial({ color: 0xe53935, roughness: 0.4 });
      const pL = new THREE.Mesh(new THREE.BoxGeometry(0.65, 8.2, 0.65), postMat);
      pL.position.set(-5.3, 4.1, 0);
      const pR = pL.clone();
      pR.position.x = 5.3;

      const cv = document.createElement('canvas');
      cv.width = 512;
      cv.height = 128;
      const ctx = cv.getContext('2d');
      const sq = 32;
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 16; x++) {
          ctx.fillStyle = (x + y) % 2 === 0 ? '#ffffff' : '#1f2a37';
          ctx.fillRect(x * sq, y * sq, sq, sq);
        }
      }
      ctx.fillStyle = '#e53935';
      ctx.fillRect(140, 22, 232, 84);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 46px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('FINISH', 256, 65);

      const banner = new THREE.Mesh(
        new THREE.BoxGeometry(11.2, 2.3, 0.42),
        new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv) })
      );
      banner.position.set(0, 7.2, 0);
      g.add(pL, pR, banner);
      this.finishArch = g;
      this.scene.add(g);
    }

    spawnNextChunk() {
      const chunk = window.ParkourTrackGen.generateChunk(this.rng, this.nextChunkIndex, this.nextChunkZ);
      this.nextChunkIndex++;
      this.nextChunkZ += chunk.length || 44;

      chunk.items.forEach((it) => this.createObstacleMesh(it));
      chunk.coins.forEach((c) => this.createCoinMesh(c));
      chunk.powerups.forEach((p) => this.createPowerupMesh(p));
    }

    createObstacleMesh(it) {
      const x = LANE_X[it.lane + 1];
      const zWorld = it.z;

      if (it.type === 'train') {
        const len = it.length || 18;
        const g = new THREE.Group();
        const sideTex = it.variant === 'blue' ? this.textures.trainBlue : this.textures.trainRed;

        // Main car body (lifted slightly above undercarriage bogies)
        const bodyH = TRAIN_HEIGHT - 0.35;
        const mats = [
          new THREE.MeshLambertMaterial({ map: sideTex }),
          new THREE.MeshLambertMaterial({ map: sideTex }),
          new THREE.MeshLambertMaterial({ map: this.textures.trainRoof }),
          new THREE.MeshLambertMaterial({ color: 0x222831 }),
          new THREE.MeshLambertMaterial({ map: this.textures.trainFront }),
          new THREE.MeshLambertMaterial({ map: this.textures.trainFront }),
        ];
        const body = new THREE.Mesh(new THREE.BoxGeometry(TRAIN_WIDTH, bodyH, len), mats);
        body.position.y = 0.35 + bodyH / 2;
        body.castShadow = true;
        body.receiveShadow = true;
        g.add(body);

        // Undercarriage chassis + wheel bogies
        const under = new THREE.Mesh(
          new THREE.BoxGeometry(TRAIN_WIDTH * 0.86, 0.38, len * 0.94),
          new THREE.MeshStandardMaterial({ color: 0x263238, roughness: 0.85 })
        );
        under.position.y = 0.2;
        g.add(under);

        // Beveled roof cap + AC units
        const acMat = new THREE.MeshStandardMaterial({ color: 0xb0bec5, roughness: 0.5 });
        [-len * 0.28, len * 0.28].forEach((az) => {
          const ac = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.24, 2.4), acMat);
          ac.position.set(0, TRAIN_HEIGHT + 0.1, az);
          g.add(ac);
        });

        // Warm headlights on oncoming moving trains
        if (it.moving) {
          const lightMat = new THREE.MeshBasicMaterial({ color: 0xfff59d });
          [-0.78, 0.78].forEach((hx) => {
            const hl = new THREE.Mesh(new THREE.CircleGeometry(0.24, 12), lightMat);
            hl.position.set(hx, 1.15, len / 2 + 0.03);
            g.add(hl);
          });
        }

        g.position.set(x, 0, -(zWorld - this.distance));
        this.worldGroup.add(g);
        this.obstacles.push({
          type: 'train',
          lane: it.lane,
          zDist: zWorld,
          length: len,
          moving: !!it.moving,
          speed: it.speed || 0,
          hornPlayed: false,
          mesh: g,
        });
      } else if (it.type === 'ramp') {
        const rampLen = it.length || 8.0;
        const g = new THREE.Group();
        const hyp = Math.hypot(rampLen, TRAIN_HEIGHT);
        const angle = Math.atan2(TRAIN_HEIGHT, rampLen);

        const plank = new THREE.Mesh(
          new THREE.BoxGeometry(2.6, 0.26, hyp),
          new THREE.MeshLambertMaterial({ map: this.textures.ramp })
        );
        plank.rotation.x = angle;
        plank.position.set(0, TRAIN_HEIGHT / 2 - 0.06, 0);
        plank.castShadow = true;
        plank.receiveShadow = true;
        g.add(plank);

        // Sturdy side support struts
        const strutMat = new THREE.MeshStandardMaterial({ color: 0x546e7a, roughness: 0.7 });
        [-1.18, 1.18].forEach((sx) => {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, TRAIN_HEIGHT - 0.1, 0.28), strutMat);
          post.position.set(sx, (TRAIN_HEIGHT - 0.1) / 2, -rampLen / 2 + 0.2);
          g.add(post);
        });

        g.position.set(x, 0, -(zWorld - this.distance));
        this.worldGroup.add(g);
        this.obstacles.push({
          type: 'ramp',
          lane: it.lane,
          zDist: zWorld,
          length: rampLen,
          mesh: g,
        });
      } else if (it.type === 'barrier_low') {
        const g = new THREE.Group();
        const postMat = new THREE.MeshStandardMaterial({ color: 0x455a64, roughness: 0.6 });
        [-1.18, 1.18].forEach((px) => {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.28, 0.2), postMat);
          post.position.set(px, 0.64, 0);
          g.add(post);
        });
        const plank = new THREE.Mesh(
          new THREE.BoxGeometry(2.65, 0.62, 0.24),
          new THREE.MeshLambertMaterial({ map: this.textures.barrier })
        );
        plank.position.set(0, 1.0, 0);
        plank.castShadow = true;
        g.add(plank);
        g.position.set(x, 0, -(zWorld - this.distance));
        this.worldGroup.add(g);
        this.obstacles.push({ type: 'barrier_low', lane: it.lane, zDist: zWorld, length: 0.9, mesh: g });
      } else if (it.type === 'barrier_high') {
        const g = new THREE.Group();
        const postMat = new THREE.MeshStandardMaterial({ color: 0x455a64, roughness: 0.6 });
        [-1.26, 1.26].forEach((px) => {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.25, 0.22), postMat);
          post.position.set(px, 1.62, 0);
          g.add(post);
        });
        const sign = new THREE.Mesh(
          new THREE.BoxGeometry(2.78, 1.05, 0.28),
          new THREE.MeshLambertMaterial({ map: this.textures.barrier })
        );
        sign.position.set(0, 2.38, 0);
        sign.castShadow = true;
        g.add(sign);
        g.position.set(x, 0, -(zWorld - this.distance));
        this.worldGroup.add(g);
        this.obstacles.push({ type: 'barrier_high', lane: it.lane, zDist: zWorld, length: 0.9, mesh: g });
      } else if (it.type === 'barrier_tall') {
        const g = new THREE.Group();
        const wall = new THREE.Mesh(
          new THREE.BoxGeometry(2.65, 2.75, 0.48),
          new THREE.MeshLambertMaterial({ map: this.textures.barrier })
        );
        wall.position.y = 1.38;
        wall.castShadow = true;
        g.add(wall);
        g.position.set(x, 0, -(zWorld - this.distance));
        this.worldGroup.add(g);
        this.obstacles.push({ type: 'barrier_tall', lane: it.lane, zDist: zWorld, length: 0.9, mesh: g });
      }
    }

    createCoinMesh(c) {
      const geo = new THREE.CylinderGeometry(0.44, 0.44, 0.14, 16);
      const mat = new THREE.MeshStandardMaterial({
        color: 0xffc107,
        emissive: 0x805500,
        emissiveIntensity: 0.25,
        metalness: 0.45,
        roughness: 0.25,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.z = Math.PI / 2;
      mesh.position.set(LANE_X[c.lane + 1], c.y, -(c.z - this.distance));
      this.worldGroup.add(mesh);
      this.coins.push({
        lane: c.lane,
        zDist: c.z,
        y: c.y,
        x: LANE_X[c.lane + 1],
        collected: false,
        popTimer: 0,
        mesh,
      });
    }

    createPowerupMesh(p) {
      const g = buildPowerupVisual(p.type);
      g.position.set(LANE_X[p.lane + 1], p.y, -(p.z - this.distance));
      this.worldGroup.add(g);
      this.powerups.push({
        type: p.type,
        lane: p.lane,
        zDist: p.z,
        y: p.y,
        collected: false,
        mesh: g,
      });
    }

    spawnBurst(x, y, z, color = 0xffca28, count = 10) {
      const geo = new THREE.SphereGeometry(0.14, 6, 6);
      const mat = new THREE.MeshBasicMaterial({ color });
      for (let i = 0; i < count; i++) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        this.particleGroup.add(m);
        this.particles.push({
          mesh: m,
          vx: (Math.random() - 0.5) * 7.5,
          vy: 1.8 + Math.random() * 5.5,
          vz: (Math.random() - 0.5) * 5.5,
          life: 0.42 + Math.random() * 0.22,
        });
      }
    }

    // Snappy Controls with Input Buffering & Instant Roll/Jump Canceling
    moveLeft() {
      if (!this.running || this.paused || this.dead || this.finished) return;
      if (this.lane > -1) {
        this.prevLane = this.lane;
        this.lane--;
        this.camRoll = 0.045;
        if (this.soundEnabled) window.ParkourAudio.lane();
      }
    }

    moveRight() {
      if (!this.running || this.paused || this.dead || this.finished) return;
      if (this.lane < 1) {
        this.prevLane = this.lane;
        this.lane++;
        this.camRoll = -0.045;
        if (this.soundEnabled) window.ParkourAudio.lane();
      }
    }

    jump() {
      if (!this.running || this.paused || this.dead || this.finished) return;
      if (this.timers.jetpack > 0) return;
      this.jumpBufferTimer = 0.16; // 160ms input buffer!
      this.tryExecuteJump();
    }

    tryExecuteJump() {
      if (this.jumpBufferTimer <= 0 || this.timers.jetpack > 0) return;
      if (this.y <= this.groundY + 0.15 || this.coyoteTimer > 0) {
        const high = this.timers.sneakers > 0;
        this.vy = high ? 23.8 : 17.6;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.rolling = false;
        this.rollTimer = 0;
        this.spawnBurst(this.x, this.y + 0.15, 0.2, 0xe8dfd0, 5);
        if (this.soundEnabled) window.ParkourAudio.jump(high);
      }
    }

    roll() {
      if (!this.running || this.paused || this.dead || this.finished) return;
      if (this.timers.jetpack > 0) return;
      if (this.y > this.groundY + 0.18) {
        // Fast-fall slam + buffer immediate ground roll on impact!
        this.vy = -38;
        this.rollBufferTimer = 0.25;
      } else {
        this.startRoll();
      }
    }

    startRoll() {
      this.rolling = true;
      this.rollTimer = this.rollDuration;
      this.rollBufferTimer = 0;
      this.spawnBurst(this.x, this.y + 0.2, 0.3, 0xd8cfc0, 6);
      if (this.soundEnabled) window.ParkourAudio.roll();
    }

    activateHoverboard(consumeFn = null) {
      if (!this.running || this.paused || this.dead || this.finished) return false;
      if (this.timers.hoverboard > 0) return false;
      if (consumeFn && !consumeFn()) return false;
      this.timers.hoverboard = 18;
      this.spawnBurst(this.x, this.y + 0.5, 0, 0xffb300, 16);
      if (this.soundEnabled) window.ParkourAudio.hoverboard();
      if (this.callbacks.onBanner) this.callbacks.onBanner('滑板護盾啟動！');
      return true;
    }

    updatePeerState(data) {
      let peer = this.peers.get(data.playerId);
      if (!peer) {
        const mesh = buildRunnerMesh(data.charId || 'mei', data.name || 'Runner');
        this.scene.add(mesh.group);
        peer = { mesh, data: { ...data }, anim: 0 };
        this.peers.set(data.playerId, peer);
      }
      peer.data = { ...peer.data, ...data };
      peer.mesh.hoverboard.visible = !!data.hoverboard;
      peer.mesh.jetpack.visible = !!data.jetpack;
    }

    removePeer(playerId) {
      const peer = this.peers.get(playerId);
      if (peer) {
        this.scene.remove(peer.mesh.group);
        this.peers.delete(playerId);
      }
    }

    start() {
      if (this.running) return;
      this.running = true;
      this.paused = false;
      this.lastTime = performance.now();
      const loop = (now) => {
        if (!this.running) return;
        const dt = Math.min(0.05, (now - this.lastTime) / 1000);
        this.lastTime = now;
        if (!this.paused) this.update(dt);
        this.renderer.render(this.scene, this.camera);
        this.rafId = requestAnimationFrame(loop);
      };
      this.rafId = requestAnimationFrame(loop);
    }

    pause(val) {
      this.paused = val;
      if (!val) this.lastTime = performance.now();
    }

    stop() {
      this.running = false;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    destroy() {
      this.stop();
      window.removeEventListener('resize', this.onResize);
      if (this.renderer) this.renderer.dispose();
    }

    handleCollision(isSideHit, obs) {
      if (this.invulnTimer > 0) return;

      if (this.timers.hoverboard > 0) {
        this.timers.hoverboard = 0;
        this.invulnTimer = 1.6;
        this.camShake = 0.5;
        this.spawnBurst(this.x, this.y + 1.1, 0, 0xff9800, 26);
        if (this.soundEnabled) window.ParkourAudio.shieldBreak();
        if (this.callbacks.onBanner) this.callbacks.onBanner('滑板震飛障礙！');
        this.obstacles.forEach((o) => {
          const dz = o.zDist - this.distance;
          if (dz > -6 && dz < 28 && o.type !== 'ramp') {
            o.cleared = true;
            o.mesh.visible = false;
          }
        });
        return;
      }

      if (isSideHit && this.stumbleTimer <= 0) {
        this.lane = this.prevLane;
        this.stumbleTimer = 5.0;
        this.invulnTimer = 0.45;
        this.camShake = 0.28;
        if (this.soundEnabled) window.ParkourAudio.stumble();
        if (this.callbacks.onBanner) this.callbacks.onBanner('擦撞絆倒！站務員逼近中');
        return;
      }

      if (this.mode === 'race' || this.mode === 'ai') {
        this.penaltyTimer = 1.3;
        this.invulnTimer = 2.0;
        this.camShake = 0.45;
        this.spawnBurst(this.x, this.y + 1.0, 0, 0xe53935, 16);
        if (this.soundEnabled) window.ParkourAudio.crash();
        if (obs) {
          obs.cleared = true;
          obs.mesh.visible = false;
        }
        if (this.callbacks.onRaceStumble) {
          this.callbacks.onRaceStumble({ distance: this.distance, score: this.score });
        }
        return;
      }

      this.dead = true;
      this.camShake = 0.55;
      this.spawnBurst(this.x, this.y + 1.0, 0, 0xe53935, 24);
      if (this.soundEnabled) window.ParkourAudio.crash();
      if (this.callbacks.onGameOver) {
        this.callbacks.onGameOver({
          score: Math.floor(this.score),
          coins: this.runCoins,
          distance: Math.floor(this.distance),
        });
      }
    }

    // Helper to compute exact surface height at any (x, zDist, curY)
    computeSurfaceY(xPos, zDist, curY) {
      let surfaceY = 0;
      for (let i = 0; i < this.obstacles.length; i++) {
        const o = this.obstacles[i];
        if (o.cleared) continue;
        const laneX = LANE_X[o.lane + 1];
        if (Math.abs(xPos - laneX) > 1.38) continue;

        const halfLen = o.length / 2;
        const dz = o.zDist - zDist; // positive if obstacle center is ahead

        if (o.type === 'ramp') {
          // Ramp front is at o.zDist - halfLen, top is at o.zDist + halfLen
          // Extra +0.7m smooth lip at top so transition to train roof is 100% seamless!
          if (dz <= halfLen + 0.3 && dz >= -halfLen - 0.7) {
            const progress = THREE.MathUtils.clamp((halfLen - dz) / o.length, 0, 1);
            surfaceY = Math.max(surfaceY, progress * TRAIN_HEIGHT);
          }
        } else if (o.type === 'train') {
          if (Math.abs(dz) <= halfLen + 0.65 && curY >= TRAIN_HEIGHT - 1.05) {
            surfaceY = Math.max(surfaceY, TRAIN_HEIGHT);
          }
        }
      }
      return surfaceY;
    }

    update(dt) {
      if (this.dead || this.finished) {
        this.updateParticles(dt);
        return;
      }

      this.elapsedMs += dt * 1000;

      const targetBaseSpeed = Math.min(42, 22 + this.distance * 0.0068);
      let currentSpeed = targetBaseSpeed;
      if (this.timers.jetpack > 0) currentSpeed = targetBaseSpeed * 1.48;
      if (this.penaltyTimer > 0) {
        this.penaltyTimer = Math.max(0, this.penaltyTimer - dt);
        currentSpeed = targetBaseSpeed * 0.36;
      }
      this.speed += (currentSpeed - this.speed) * Math.min(1, dt * 6);

      const moveDist = this.speed * dt;
      this.distance += moveDist;

      const mult = this.timers.multiplier > 0 ? 2 : 1;
      this.score += moveDist * 1.5 * mult;

      // Decrement timers
      if (this.stumbleTimer > 0) this.stumbleTimer = Math.max(0, this.stumbleTimer - dt);
      if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
      if (this.jumpBufferTimer > 0) this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
      if (this.rollBufferTimer > 0) this.rollBufferTimer = Math.max(0, this.rollBufferTimer - dt);
      if (this.landingSquash > 0) this.landingSquash = Math.max(0, this.landingSquash - dt * 5);
      Object.keys(this.timers).forEach((k) => {
        if (this.timers[k] > 0) this.timers[k] = Math.max(0, this.timers[k] - dt);
      });

      while (this.nextChunkZ - this.distance < 165) {
        this.spawnNextChunk();
      }

      // Exact mathematically locked UV scroll!
      this.textures.track.offset.y = -(this.distance / TRACK_TILE_METERS) % 1;
      this.textures.brick.offset.x = (this.distance / 5.0) % 1;

      this.scenery.forEach((s) => {
        s.position.z += moveDist;
        if (s.position.z > 22) s.position.z -= 196;
      });
      this.clouds.forEach((c) => {
        c.position.z += moveDist * 0.1;
        if (c.position.z > 15) c.position.z -= 145;
      });

      // Lateral lane movement
      const targetX = LANE_X[this.lane + 1];
      const dx = targetX - this.x;
      this.x += dx * Math.min(1, dt * 16.5);

      // Update moving trains & obstacle visual positions
      for (let i = 0; i < this.obstacles.length; i++) {
        const o = this.obstacles[i];
        if (o.cleared) continue;
        if (o.moving) {
          o.zDist -= o.speed * dt;
          const dzCheck = o.zDist - this.distance;
          if (!o.hornPlayed && dzCheck < 42 && dzCheck > 0 && Math.abs(o.lane - this.lane) <= 1) {
            o.hornPlayed = true;
            if (this.soundEnabled) window.ParkourAudio.trainHorn();
          }
        }
        o.mesh.position.z = -(o.zDist - this.distance);
      }

      // Seamless ground / ramp / roof height
      const prevGroundY = this.groundY;
      this.groundY = this.computeSurfaceY(this.x, this.distance, this.y);

      // Vertical physics
      if (this.timers.jetpack > 0) {
        this.y += (8.2 - this.y) * Math.min(1, dt * 8);
        this.vy = 0;
        this.rolling = false;
        this.jetpackCoinAcc += moveDist;
        if (this.jetpackCoinAcc > 3.0) {
          this.jetpackCoinAcc = 0;
          this.createCoinMesh({ lane: this.lane, z: this.distance + 28, y: 8.2 });
        }
        if (Math.random() < 0.55) {
          this.spawnBurst(this.x, this.y + 0.6, 0.5, Math.random() < 0.5 ? 0xe53935 : 0xffca28, 1);
        }
      } else {
        const isGroundedNow = this.y <= this.groundY + 0.08 && this.vy <= 0;
        if (isGroundedNow) {
          this.coyoteTimer = 0.11; // 110ms coyote time when running off a train roof!
        } else {
          this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
        }

        this.vy -= GRAVITY * dt;
        this.y += this.vy * dt;

        // Snap cleanly onto ramps while running up them
        if (this.groundY > prevGroundY && this.y < this.groundY && this.vy <= 2) {
          this.y = this.groundY;
          this.vy = 0;
        }

        if (this.y <= this.groundY) {
          if (!this.wasGrounded && this.vy < -10) {
            this.landingSquash = 1.0;
            this.spawnBurst(this.x, this.groundY + 0.12, 0.1, 0xe8dfd0, 6);
            if (this.rollBufferTimer > 0) this.startRoll();
          }
          this.y = this.groundY;
          this.vy = 0;
          this.wasGrounded = true;
        } else {
          this.wasGrounded = false;
        }

        // Execute buffered jump on exact landing frame
        this.tryExecuteJump();
      }

      // Roll timer
      if (this.rolling) {
        this.rollTimer -= dt;
        if (this.rollTimer <= 0) this.rolling = false;
      }

      // Running footstep dust
      if (this.y <= this.groundY + 0.1 && this.timers.jetpack <= 0) {
        this.dustAcc += dt;
        if (this.dustAcc > 0.18) {
          this.dustAcc = 0;
          this.spawnBurst(this.x, this.groundY + 0.08, 0.3, 0xd9cbb8, 1);
        }
      }

      // Obstacle collisions
      if (this.timers.jetpack <= 0) {
        for (let i = 0; i < this.obstacles.length; i++) {
          const o = this.obstacles[i];
          if (o.cleared || o.type === 'ramp') continue;
          const relZ = -(o.zDist - this.distance);
          const halfLen = o.length / 2;
          const laneX = LANE_X[o.lane + 1];
          const xDist = Math.abs(this.x - laneX);

          if (xDist < 1.12 && Math.abs(relZ) < halfLen + 0.38) {
            if (o.type === 'train') {
              if (this.y < TRAIN_HEIGHT - 0.95) {
                const isSide = relZ > -halfLen + 1.0 && relZ < halfLen - 1.0;
                this.handleCollision(isSide, o);
              }
            } else if (o.type === 'barrier_low') {
              if (this.y < 1.15) this.handleCollision(false, o);
            } else if (o.type === 'barrier_high') {
              if (!this.rolling && this.y < 2.65) this.handleCollision(false, o);
            } else if (o.type === 'barrier_tall') {
              if (this.y < 2.55) this.handleCollision(false, o);
            }
          }
        }
      }

      // Coins update with smooth pop-out pickup animation
      const magnetActive = this.timers.magnet > 0;
      for (let i = this.coins.length - 1; i >= 0; i--) {
        const c = this.coins[i];
        if (c.collected) {
          c.popTimer -= dt;
          c.mesh.position.y += dt * 6;
          c.mesh.scale.setScalar(Math.max(0.01, c.popTimer * 5));
          if (c.popTimer <= 0) {
            this.worldGroup.remove(c.mesh);
            this.coins.splice(i, 1);
          }
          continue;
        }
        let relZ = -(c.zDist - this.distance);
        c.mesh.rotation.y += dt * 4.6;

        if (magnetActive && relZ > -22 && relZ < 4) {
          c.x += (this.x - c.x) * Math.min(1, dt * 13);
          c.y += (this.y + 1.1 - c.y) * Math.min(1, dt * 13);
          c.zDist -= moveDist * 1.5;
          relZ = -(c.zDist - this.distance);
        }

        c.mesh.position.set(c.x, c.y, relZ);

        if (Math.abs(relZ) < 1.3 && Math.abs(c.x - this.x) < 1.28 && Math.abs(c.y - (this.y + 1.0)) < 1.4) {
          c.collected = true;
          c.popTimer = 0.2;
          this.runCoins++;
          this.score += 10 * mult;
          if (this.soundEnabled) window.ParkourAudio.coin();
          this.spawnBurst(c.x, c.y, 0, 0xffd54f, 4);
        } else if (relZ > 12) {
          this.worldGroup.remove(c.mesh);
          this.coins.splice(i, 1);
        }
      }

      // Power-ups update
      for (let i = this.powerups.length - 1; i >= 0; i--) {
        const p = this.powerups[i];
        if (p.collected) continue;
        const relZ = -(p.zDist - this.distance);
        p.mesh.position.set(LANE_X[p.lane + 1], p.y + Math.sin(this.elapsedMs * 0.0055) * 0.25, relZ);
        p.mesh.rotation.y += dt * 3.0;

        if (Math.abs(relZ) < 1.45 && Math.abs(LANE_X[p.lane + 1] - this.x) < 1.4 && Math.abs(p.y - (this.y + 1.0)) < 1.6) {
          p.collected = true;
          p.mesh.visible = false;
          this.collectPowerup(p.type);
        } else if (relZ > 12) {
          this.worldGroup.remove(p.mesh);
          this.powerups.splice(i, 1);
        }
      }

      // Prune passed obstacles
      for (let i = this.obstacles.length - 1; i >= 0; i--) {
        const o = this.obstacles[i];
        if (o.mesh.position.z - o.length / 2 > 18) {
          this.worldGroup.remove(o.mesh);
          this.obstacles.splice(i, 1);
        }
      }

      // Animate player mesh with real 360-degree somersault roll & squash-and-stretch!
      this.runAnim += dt * (this.speed * 0.56);
      const pm = this.playerMesh;
      pm.group.position.set(this.x, this.y, 0);
      pm.bodyRoot.rotation.z = THREE.MathUtils.clamp(-dx * 0.14, -0.34, 0.34);
      pm.hoverboard.visible = this.timers.hoverboard > 0;
      pm.jetpack.visible = this.timers.jetpack > 0;
      pm.springL.visible = this.timers.sneakers > 0;
      pm.springR.visible = this.timers.sneakers > 0;
      pm.shadow.position.y = Math.max(0.04, this.groundY - this.y + 0.04);
      pm.shadow.scale.setScalar(Math.max(0.35, 1 - (this.y - this.groundY) * 0.11));

      const sqY = 1 - this.landingSquash * 0.16;
      const sqXZ = 1 + this.landingSquash * 0.1;

      if (this.rolling) {
        const rollProg = 1 - this.rollTimer / this.rollDuration;
        pm.bodyRoot.position.y = 0.62;
        pm.bodyRoot.rotation.x = -rollProg * Math.PI * 2; // Crisp forward somersault!
        pm.bodyRoot.scale.set(1.0, 0.85, 1.0);
        pm.legL.rotation.x = -1.1;
        pm.legR.rotation.x = -1.1;
        pm.armL.rotation.x = -1.2;
        pm.armR.rotation.x = -1.2;
      } else {
        pm.bodyRoot.position.y = 1.0 + (this.timers.hoverboard > 0 ? 0.22 : 0);
        pm.bodyRoot.scale.set(sqXZ, sqY, sqXZ);

        if (this.timers.jetpack > 0) {
          pm.bodyRoot.rotation.x = 0.42;
          pm.bodyRoot.rotation.y = 0;
          pm.legL.rotation.x = 0.35;
          pm.legR.rotation.x = -0.15;
          pm.armL.rotation.x = -0.4;
          pm.armR.rotation.x = -0.4;
        } else if (this.y > this.groundY + 0.2) {
          pm.bodyRoot.rotation.x = 0.12;
          pm.bodyRoot.rotation.y = 0;
          pm.legL.rotation.x = -0.55;
          pm.legR.rotation.x = 0.45;
          pm.armL.rotation.x = -0.9;
          pm.armR.rotation.x = -0.9;
        } else if (this.timers.hoverboard > 0) {
          pm.bodyRoot.rotation.x = 0;
          pm.bodyRoot.rotation.y = 0.55;
          pm.legL.rotation.x = 0;
          pm.legR.rotation.x = 0;
          pm.armL.rotation.x = 0.2;
          pm.armR.rotation.x = -0.2;
        } else {
          pm.bodyRoot.rotation.x = 0.1;
          pm.bodyRoot.rotation.y = 0;
          const swing = Math.sin(this.runAnim) * 0.98;
          pm.legL.rotation.x = swing;
          pm.legR.rotation.x = -swing;
          pm.armL.rotation.x = -swing * 0.85;
          pm.armR.rotation.x = swing * 0.85;
        }
      }

      // Guard animation
      const guardTargetZ = this.stumbleTimer > 0 ? 2.4 : (this.distance < 32 ? 3.4 + this.distance * 0.18 : 11);
      this.guardMesh.group.position.z += (guardTargetZ - this.guardMesh.group.position.z) * Math.min(1, dt * 4);
      this.guardMesh.group.position.x += (this.x - this.guardMesh.group.position.x) * Math.min(1, dt * 6);
      this.guardMesh.group.visible = this.guardMesh.group.position.z < 9.6;
      const gSwing = Math.sin(this.runAnim * 1.15) * 0.85;
      this.guardMesh.legL.rotation.x = gSwing;
      this.guardMesh.legR.rotation.x = -gSwing;
      this.guardMesh.dog.position.y = Math.abs(Math.sin(this.runAnim * 1.5)) * 0.2;

      // Finish arch
      if (this.finishArch) {
        const archZ = -(this.targetDistance - this.distance);
        this.finishArch.position.set(0, 0, archZ);
        this.finishArch.visible = archZ > -145 && archZ < 20;
        if (this.distance >= this.targetDistance && !this.finished) {
          this.finished = true;
          if (this.soundEnabled) window.ParkourAudio.win();
          if (this.callbacks.onFinish) {
            this.callbacks.onFinish({
              score: Math.floor(this.score),
              coins: this.runCoins,
              distance: this.targetDistance,
              timeMs: Math.round(this.elapsedMs),
            });
          }
        }
      }

      // Update online peers with full jump/roll animations
      for (const peer of this.peers.values()) {
        const d = peer.data;
        const relZ = -(d.distance - this.distance);
        peer.mesh.group.visible = d.alive !== false && relZ > -115 && relZ < 22;
        peer.mesh.group.position.x += ((d.x || 0) - peer.mesh.group.position.x) * Math.min(1, dt * 12);
        peer.mesh.group.position.y += ((d.y || 0) - peer.mesh.group.position.y) * Math.min(1, dt * 12);
        peer.mesh.group.position.z += (relZ - peer.mesh.group.position.z) * Math.min(1, dt * 12);
        peer.anim += dt * 14;
        if (d.rolling) {
          peer.mesh.bodyRoot.rotation.x -= dt * 12;
        } else {
          peer.mesh.bodyRoot.rotation.x = 0.08;
          const s = Math.sin(peer.anim) * 0.9;
          peer.mesh.legL.rotation.x = s;
          peer.mesh.legR.rotation.x = -s;
          peer.mesh.armL.rotation.x = -s * 0.8;
          peer.mesh.armR.rotation.x = s * 0.8;
        }
      }

      // Obstacle-aware AI racers!
      if (this.aiRacers.length > 0) {
        this.updateAIRacers(dt);
      }

      this.updateParticles(dt);

      // Dynamic speed-responsive camera (FOV widens smoothly as you accelerate!)
      const targetFov = 60 + Math.min(9, (this.speed - 22) * 0.42);
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 4);
        this.camera.updateProjectionMatrix();
      }
      this.camRoll *= Math.max(0, 1 - dt * 8);

      const camX = this.x * 0.56 + (this.camShake > 0 ? (Math.random() - 0.5) * this.camShake : 0);
      const camY = (this.timers.jetpack > 0 ? 11.4 : 5.3 + this.y * 0.65) + (this.camShake > 0 ? (Math.random() - 0.5) * this.camShake : 0);
      this.camShake = Math.max(0, this.camShake - dt * 1.9);
      this.camera.position.x += (camX - this.camera.position.x) * Math.min(1, dt * 9);
      this.camera.position.y += (camY - this.camera.position.y) * Math.min(1, dt * 7);
      this.camera.lookAt(this.x * 0.3, this.y + 1.85, -14);
      this.camera.rotation.z += this.camRoll;

      if (this.callbacks.onTick) {
        this.callbacks.onTick(this.getSnapshot());
      }
    }

    // Smart Obstacle-Aware AI Racers: scan ahead, dodge trains, jump low barriers, roll under high barriers, climb ramps!
    updateAIRacers(dt) {
      const baseSpeed = Math.min(42, 22 + this.distance * 0.0068);
      this.aiRacers.forEach((ai) => {
        if (ai.finished) return;
        let pace = ai.basePace;
        const gap = ai.distance - this.distance;
        if (gap > 55) pace *= 0.94;
        if (gap < -55) pace *= 1.05;

        ai.distance += baseSpeed * pace * dt;
        ai.score += baseSpeed * pace * dt * 1.5;
        ai.laneCd = Math.max(0, ai.laneCd - dt);

        // Scan obstacles 2m..18m ahead of this AI racer
        let threat = null;
        for (let i = 0; i < this.obstacles.length; i++) {
          const o = this.obstacles[i];
          if (o.cleared || o.lane !== ai.lane) continue;
          const frontZ = o.zDist - o.length / 2;
          const distToFront = frontZ - ai.distance;
          if (distToFront > 0.5 && distToFront < 14) {
            threat = o;
            break;
          }
        }

        if (threat) {
          if (threat.type === 'barrier_low' && ai.y <= ai.groundY + 0.15) {
            ai.vy = 17.2;
          } else if (threat.type === 'barrier_high' && !ai.rolling) {
            ai.rolling = true;
            ai.rollTimer = 0.55;
          } else if ((threat.type === 'train' && ai.y < TRAIN_HEIGHT - 0.8) || threat.type === 'barrier_tall') {
            if (ai.laneCd <= 0) {
              // Pick a safe neighboring lane
              const candidates = [-1, 0, 1].filter((l) => l !== ai.lane);
              const safe = candidates.find((l) => {
                return !this.obstacles.some((o) => {
                  if (o.cleared || o.lane !== l || o.type === 'ramp') return false;
                  return Math.abs(o.zDist - ai.distance) < o.length / 2 + 12;
                });
              });
              ai.lane = safe !== undefined ? safe : candidates[0];
              ai.laneCd = 0.45;
            }
          }
        }

        ai.x += (LANE_X[ai.lane + 1] - ai.x) * Math.min(1, dt * 11);
        ai.groundY = this.computeSurfaceY(ai.x, ai.distance, ai.y);
        ai.vy -= GRAVITY * dt;
        ai.y += ai.vy * dt;
        if (ai.y <= ai.groundY) {
          ai.y = ai.groundY;
          ai.vy = 0;
        }
        if (ai.rolling) {
          ai.rollTimer -= dt;
          if (ai.rollTimer <= 0) ai.rolling = false;
        }

        const relZ = -(ai.distance - this.distance);
        ai.mesh.group.visible = relZ > -115 && relZ < 22;
        ai.mesh.group.position.set(ai.x, ai.y, relZ);
        if (ai.rolling) {
          ai.mesh.bodyRoot.rotation.x -= dt * 11;
        } else {
          ai.mesh.bodyRoot.rotation.x = 0.08;
          const s = Math.sin(this.elapsedMs * 0.015 + ai.basePace * 10) * 0.9;
          ai.mesh.legL.rotation.x = s;
          ai.mesh.legR.rotation.x = -s;
          ai.mesh.armL.rotation.x = -s * 0.8;
          ai.mesh.armR.rotation.x = s * 0.8;
        }

        if (ai.distance >= this.targetDistance && !ai.finished) {
          ai.finished = true;
          ai.finishTime = Math.round(this.elapsedMs);
        }
      });
    }

    collectPowerup(type) {
      const lvl = this.upgrades[type] || 0;
      const labels = {
        jetpack: '噴射背包起飛！',
        magnet: '金幣磁鐵啟動！',
        sneakers: '彈簧跳鞋啟動！',
        multiplier: '雙倍積分啟動！',
      };
      if (type === 'jetpack') this.timers.jetpack = 6.5 + lvl * 1.5;
      if (type === 'magnet') this.timers.magnet = 11 + lvl * 2.2;
      if (type === 'sneakers') this.timers.sneakers = 11 + lvl * 2.2;
      if (type === 'multiplier') this.timers.multiplier = 14 + lvl * 2.5;
      this.spawnBurst(this.x, this.y + 1.2, 0, 0x4caf50, 16);
      if (this.soundEnabled) window.ParkourAudio.powerup();
      if (this.callbacks.onBanner) this.callbacks.onBanner(labels[type] || '道具啟動！');
    }

    updateParticles(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.life -= dt;
        pt.mesh.position.x += pt.vx * dt;
        pt.mesh.position.y += pt.vy * dt;
        pt.mesh.position.z += pt.vz * dt;
        pt.vy -= 18 * dt;
        pt.mesh.scale.setScalar(Math.max(0.01, pt.life * 2.2));
        if (pt.life <= 0) {
          this.particleGroup.remove(pt.mesh);
          this.particles.splice(i, 1);
        }
      }
    }

    getSnapshot() {
      return {
        distance: Math.floor(this.distance),
        score: Math.floor(this.score),
        coins: this.runCoins,
        speed: Math.round(this.speed),
        x: this.x,
        y: this.y,
        lane: this.lane,
        rolling: this.rolling,
        jumping: this.y > this.groundY + 0.15,
        jetpack: this.timers.jetpack > 0,
        hoverboard: this.timers.hoverboard > 0,
        timers: { ...this.timers },
        alive: !this.dead,
        finished: this.finished,
        aiRacers: this.aiRacers.map((a) => ({
          id: a.id,
          name: a.name,
          charId: a.charId,
          distance: Math.floor(a.distance),
          score: Math.floor(a.score),
          finished: a.finished,
          finishTime: a.finishTime,
        })),
      };
    }
  }

  return Engine;
})();
