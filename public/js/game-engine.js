// Wusper Parkour - 3D Three.js Subway Surfers Game Engine
// Sunny daytime urban railyard with textured trains, ramps, barriers, power-ups,
// chasing guard, AI racers, real-time online peers, and 2P split-screen support.

window.CHARACTERS = [
  {
    id: 'kai',
    name: '阿凱 Kai',
    desc: '熱血街頭跑者，反應敏捷均衡',
    avatar: 'assets/char-kai.png',
    cost: 0,
    colors: { cap: 0xe53935, shirt: 0x19a7b8, pants: 0x2f3b4c, shoes: 0xffffff, skin: 0xf4c29f, hair: 0x4a2c1a },
  },
  {
    id: 'mei',
    name: '小梅 Mei',
    desc: '鐵道塗鴉客，輕盈俐落',
    avatar: 'assets/char-mei.jpg',
    cost: 150,
    colors: { cap: 0xffc107, shirt: 0x3b6ea5, pants: 0x263238, shoes: 0xff7043, skin: 0xf7cbb0, hair: 0x3b2314 },
  },
  {
    id: 'leo',
    name: '里歐 Leo',
    desc: '反戴帽滑板好手，節奏感十足',
    avatar: 'assets/char-leo.jpg',
    cost: 350,
    colors: { cap: 0x2e7d32, shirt: 0xef6c00, pants: 0x37474f, shoes: 0xfff8e1, skin: 0xf3be98, hair: 0x5d3a1a },
  },
  {
    id: 'hana',
    name: '花奈 Hana',
    desc: '陽光田徑少女，衝刺爆發力強',
    avatar: 'assets/char-hana.jpg',
    cost: 600,
    colors: { cap: 0xffffff, shirt: 0xf0625d, pants: 0x2c3e50, shoes: 0xffd54f, skin: 0xf8d0b6, hair: 0x5c3620 },
  },
];

window.ParkourEngine = (function () {
  const LANE_X = [-3.1, 0, 3.1];
  const TRAIN_HEIGHT = 3.25;
  const TRAIN_WIDTH = 2.65;
  const CHUNK_LEN = 36;
  const GRAVITY = 48;

  // Shared texture loader cache
  let sharedTextures = null;
  function getTextures() {
    if (sharedTextures) return sharedTextures;
    const loader = new THREE.TextureLoader();
    const loadTex = (path, repeatX = 1, repeatY = 1) => {
      const t = loader.load(path);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repeatX, repeatY);
      t.encoding = THREE.sRGBEncoding;
      return t;
    };
    sharedTextures = {
      track: loadTex('assets/track-ground.jpg', 1, 14),
      brick: loadTex('assets/brick-wall.jpg', 18, 1),
      trainRed: loadTex('assets/train-red-side.jpg', 1, 1),
      trainBlue: loadTex('assets/train-blue-side.jpg', 1, 1),
      trainFront: loadTex('assets/train-front.jpg', 1, 1),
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
    ctx.roundRect(12, 10, 232, 44, 16);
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
    sp.scale.set(2.4, 0.6, 1);
    return sp;
  }

  function buildRunnerMesh(charId, labelText = null) {
    const def = window.CHARACTERS.find((c) => c.id === charId) || window.CHARACTERS[0];
    const col = def.colors;
    const group = new THREE.Group();

    const matSkin = new THREE.MeshLambertMaterial({ color: col.skin });
    const matShirt = new THREE.MeshLambertMaterial({ color: col.shirt });
    const matPants = new THREE.MeshLambertMaterial({ color: col.pants });
    const matCap = new THREE.MeshLambertMaterial({ color: col.cap });
    const matShoe = new THREE.MeshLambertMaterial({ color: col.shoes });
    const matHair = new THREE.MeshLambertMaterial({ color: col.hair });

    const bodyRoot = new THREE.Group();
    group.add(bodyRoot);

    // Torso
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.78, 0.42), matShirt);
    torso.position.y = 1.12;
    torso.castShadow = true;
    bodyRoot.add(torso);

    // Backpack
    const pack = new THREE.Mesh(
      new THREE.BoxGeometry(0.48, 0.52, 0.22),
      new THREE.MeshLambertMaterial({ color: 0xf59e0b })
    );
    pack.position.set(0, 1.15, 0.28);
    pack.castShadow = true;
    bodyRoot.add(pack);

    // Head
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), matSkin);
    head.position.y = 1.78;
    head.castShadow = true;
    bodyRoot.add(head);

    // Hair & Cap
    const hair = new THREE.Mesh(new THREE.BoxGeometry(0.53, 0.22, 0.53), matHair);
    hair.position.set(0, 1.92, 0.03);
    bodyRoot.add(hair);

    const capTop = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.18, 0.54), matCap);
    capTop.position.set(0, 2.04, 0);
    bodyRoot.add(capTop);

    const capBrim = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.06, 0.26), matCap);
    capBrim.position.set(0, 1.98, charId === 'leo' ? 0.34 : -0.32);
    bodyRoot.add(capBrim);

    // Limbs with pivot groups
    const makeLimb = (w, h, d, mat, x, y) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.y = -h / 2;
      mesh.castShadow = true;
      pivot.add(mesh);
      bodyRoot.add(pivot);
      return pivot;
    };

    const armL = makeLimb(0.2, 0.62, 0.2, matShirt, -0.45, 1.45);
    const armR = makeLimb(0.2, 0.62, 0.2, matShirt, 0.45, 1.45);
    const legL = makeLimb(0.24, 0.68, 0.24, matPants, -0.18, 0.74);
    const legR = makeLimb(0.24, 0.68, 0.24, matPants, 0.18, 0.74);

    // Shoes
    const shoeGeo = new THREE.BoxGeometry(0.27, 0.18, 0.38);
    const shoeL = new THREE.Mesh(shoeGeo, matShoe);
    shoeL.position.set(0, -0.68, -0.06);
    legL.add(shoeL);
    const shoeR = new THREE.Mesh(shoeGeo, matShoe);
    shoeR.position.set(0, -0.68, -0.06);
    legR.add(shoeR);

    // Hoverboard (hidden unless active)
    const hoverboard = new THREE.Group();
    const boardDeck = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.12, 1.9),
      new THREE.MeshLambertMaterial({ color: 0xffb300 })
    );
    const boardStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.13, 1.92),
      new THREE.MeshLambertMaterial({ color: 0xe53935 })
    );
    hoverboard.add(boardDeck, boardStripe);
    hoverboard.position.y = 0.14;
    hoverboard.visible = false;
    group.add(hoverboard);

    // Jetpack (hidden unless active)
    const jetpack = new THREE.Group();
    const tankGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.56, 10);
    const tankL = new THREE.Mesh(tankGeo, new THREE.MeshLambertMaterial({ color: 0xe53935 }));
    tankL.position.set(-0.18, 1.18, 0.36);
    const tankR = new THREE.Mesh(tankGeo, new THREE.MeshLambertMaterial({ color: 0xffca28 }));
    tankR.position.set(0.18, 1.18, 0.36);
    jetpack.add(tankL, tankR);
    jetpack.visible = false;
    bodyRoot.add(jetpack);

    // Ground shadow blob
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.62, 16),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28 })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    group.add(shadow);

    let labelSprite = null;
    if (labelText) {
      labelSprite = makeNameSprite(labelText, '#1f2a37');
      labelSprite.position.set(0, 2.75, 0);
      group.add(labelSprite);
    }

    return {
      group,
      bodyRoot,
      armL,
      armR,
      legL,
      legR,
      hoverboard,
      jetpack,
      shadow,
      labelSprite,
    };
  }

  function buildGuardMesh() {
    const group = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 0.92, 0.52),
      new THREE.MeshLambertMaterial({ color: 0x1e3a5f })
    );
    body.position.y = 1.15;
    body.castShadow = true;
    group.add(body);

    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.5, 0.52),
      new THREE.MeshLambertMaterial({ color: 0xf1bfa0 })
    );
    head.position.y = 1.84;
    group.add(head);

    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(0.58, 0.22, 0.58),
      new THREE.MeshLambertMaterial({ color: 0x142742 })
    );
    cap.position.y = 2.12;
    group.add(cap);

    const legGeo = new THREE.BoxGeometry(0.28, 0.72, 0.28);
    const legMat = new THREE.MeshLambertMaterial({ color: 0x162436 });
    const legL = new THREE.Mesh(legGeo, legMat);
    legL.position.set(-0.22, 0.36, 0);
    const legR = new THREE.Mesh(legGeo, legMat);
    legR.position.set(0.22, 0.36, 0);
    group.add(legL, legR);

    // Guard dog beside inspector
    const dog = new THREE.Group();
    const dogBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.42, 0.85),
      new THREE.MeshLambertMaterial({ color: 0x8d5524 })
    );
    dogBody.position.set(0.95, 0.48, -0.2);
    const dogHead = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.36, 0.4),
      new THREE.MeshLambertMaterial({ color: 0x6f4019 })
    );
    dogHead.position.set(0.95, 0.72, -0.62);
    dog.add(dogBody, dogHead);
    group.add(dog);

    return { group, legL, legR, dog };
  }

  class Engine {
    constructor(container, options = {}) {
      this.container = container;
      this.charId = options.charId || 'kai';
      this.upgrades = options.upgrades || { jetpack: 0, magnet: 0, sneakers: 0, multiplier: 0 };
      this.mode = options.mode || 'solo'; // solo | race | survival | ai | split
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
      this.scene.background = new THREE.Color(0x74c7f7);
      this.scene.fog = new THREE.Fog(0xa8defa, 45, 135);

      this.camera = new THREE.PerspectiveCamera(60, w / h, 0.1, 180);
      this.camera.position.set(0, 5.4, 9.5);

      this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
      this.renderer.setSize(w, h);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.outputEncoding = THREE.sRGBEncoding;

      this.container.innerHTML = '';
      this.container.appendChild(this.renderer.domElement);

      // Warm sunny daylight lighting
      const hemi = new THREE.HemisphereLight(0xdff4ff, 0x9c8265, 0.85);
      this.scene.add(hemi);

      const sun = new THREE.DirectionalLight(0xfff6e0, 1.05);
      sun.position.set(22, 38, 18);
      sun.castShadow = true;
      sun.shadow.mapSize.width = 1024;
      sun.shadow.mapSize.height = 1024;
      sun.shadow.camera.near = 5;
      sun.shadow.camera.far = 110;
      sun.shadow.camera.left = -22;
      sun.shadow.camera.right = 22;
      sun.shadow.camera.top = 28;
      sun.shadow.camera.bottom = -28;
      this.scene.add(sun);

      this.textures = getTextures();
      this.buildEnvironment();

      // Dynamic world groups
      this.worldGroup = new THREE.Group();
      this.scene.add(this.worldGroup);

      this.particles = [];
      this.particleGroup = new THREE.Group();
      this.scene.add(this.particleGroup);

      // Player
      this.playerMesh = buildRunnerMesh(this.charId);
      this.scene.add(this.playerMesh.group);

      // Guard
      this.guardMesh = buildGuardMesh();
      this.guardMesh.group.position.set(0, 0, 4.2);
      this.scene.add(this.guardMesh.group);

      // Peers (online or AI)
      this.peers = new Map();
      this.aiRacers = [];

      // Finish arch (for race mode)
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
      // Three parallel railway track strips with generated ballast/tie/rail texture
      const trackGeo = new THREE.PlaneGeometry(3.1, 160);
      for (let i = 0; i < 3; i++) {
        const mat = new THREE.MeshLambertMaterial({ map: this.textures.track });
        const strip = new THREE.Mesh(trackGeo, mat);
        strip.rotation.x = -Math.PI / 2;
        strip.position.set(LANE_X[i], 0, -64);
        strip.receiveShadow = true;
        this.scene.add(strip);
      }

      // Sidewalk curbs
      const curbMat = new THREE.MeshLambertMaterial({ color: 0xd6cfc2 });
      [-5.6, 5.6].forEach((x) => {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.35, 160), curbMat);
        curb.position.set(x, 0.16, -64);
        curb.receiveShadow = true;
        this.scene.add(curb);
      });

      // Left & Right Brick Graffiti Retaining Walls
      const wallMat = new THREE.MeshLambertMaterial({ map: this.textures.brick });
      const wallGeo = new THREE.BoxGeometry(0.8, 4.4, 160);
      [-6.8, 6.8].forEach((x) => {
        const wall = new THREE.Mesh(wallGeo, wallMat);
        wall.position.set(x, 2.2, -64);
        wall.receiveShadow = true;
        this.scene.add(wall);
      });

      // Fluffy daytime clouds in the sky
      const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92 });
      this.clouds = [];
      for (let i = 0; i < 14; i++) {
        const cg = new THREE.Group();
        const c1 = new THREE.Mesh(new THREE.SphereGeometry(3.2, 10, 8), cloudMat);
        const c2 = new THREE.Mesh(new THREE.SphereGeometry(2.4, 10, 8), cloudMat);
        c2.position.set(2.6, -0.5, 0);
        const c3 = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 8), cloudMat);
        c3.position.set(-2.5, -0.6, 0);
        cg.add(c1, c2, c3);
        cg.position.set((Math.random() - 0.5) * 90, 26 + Math.random() * 14, -30 - Math.random() * 110);
        this.scene.add(cg);
        this.clouds.push(cg);
      }

      // Scrolling urban scenery (buildings, trees, overhead gantry arches)
      this.scenery = [];
      const bColors = [0xe8b89a, 0xd98a6c, 0xf2d7a7, 0xc7d6e2, 0xe5a97c];
      for (let i = 0; i < 14; i++) {
        const z = -i * 14;
        [-1, 1].forEach((side) => {
          const prop = new THREE.Group();
          if (i % 2 === 0) {
            // Sunlit city building
            const h = 7 + (i * 3) % 8;
            const bMesh = new THREE.Mesh(
              new THREE.BoxGeometry(6, h, 8),
              new THREE.MeshLambertMaterial({ color: bColors[(i + (side > 0 ? 2 : 0)) % bColors.length] })
            );
            bMesh.position.y = h / 2 + 2;
            prop.add(bMesh);
            // Roof trim
            const roof = new THREE.Mesh(
              new THREE.BoxGeometry(6.3, 0.5, 8.3),
              new THREE.MeshLambertMaterial({ color: 0x8c563b })
            );
            roof.position.y = h + 2.2;
            prop.add(roof);
          } else {
            // Lush green street tree
            const trunk = new THREE.Mesh(
              new THREE.CylinderGeometry(0.32, 0.42, 3.2, 8),
              new THREE.MeshLambertMaterial({ color: 0x7b4f2c })
            );
            trunk.position.y = 4.2;
            const crown = new THREE.Mesh(
              new THREE.SphereGeometry(2.1, 10, 8),
              new THREE.MeshLambertMaterial({ color: 0x4caf50 })
            );
            crown.position.y = 6.5;
            prop.add(trunk, crown);
          }
          prop.position.set(side * 10.6, 0, z);
          this.scene.add(prop);
          this.scenery.push(prop);
        });

        // Overhead rail gantry every 3rd slot
        if (i % 3 === 0) {
          const gantry = new THREE.Group();
          const poleMat = new THREE.MeshLambertMaterial({ color: 0x607d8b });
          const pL = new THREE.Mesh(new THREE.BoxGeometry(0.35, 8.2, 0.35), poleMat);
          pL.position.set(-6.1, 4.1, 0);
          const pR = new THREE.Mesh(new THREE.BoxGeometry(0.35, 8.2, 0.35), poleMat);
          pR.position.set(6.1, 4.1, 0);
          const bar = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.35, 0.35), poleMat);
          bar.position.set(0, 8.0, 0);
          gantry.add(pL, pR, bar);
          gantry.position.set(0, 0, z);
          this.scene.add(gantry);
          this.scenery.push(gantry);
        }
      }
    }

    setCharacter(charId) {
      this.charId = charId;
      if (this.playerMesh) {
        this.scene.remove(this.playerMesh.group);
      }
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
      this.baseSpeed = 21;
      this.speed = this.baseSpeed;
      this.elapsedMs = 0;

      // Player physics state
      this.lane = 0;
      this.prevLane = 0;
      this.x = 0;
      this.y = 0;
      this.vy = 0;
      this.groundY = 0;
      this.rolling = false;
      this.rollTimer = 0;
      this.stumbleTimer = 0;
      this.penaltyTimer = 0;
      this.invulnTimer = 0;
      this.runAnim = 0;
      this.camShake = 0;

      // Active power-up timers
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

      // Pre-generate 5 chunks ahead
      for (let i = 0; i < 5; i++) {
        this.spawnNextChunk();
      }

      // Race finish line banner
      if (this.mode === 'race' || this.mode === 'ai') {
        this.buildFinishArch();
      }

      // Setup AI racers if AI mode
      if (this.mode === 'ai') {
        const aiDefs = [
          { id: 'ai_1', name: '疾風小梅', charId: 'mei', basePace: 0.99, skill: 0.94 },
          { id: 'ai_2', name: '滑板里歐', charId: 'leo', basePace: 1.02, skill: 0.91 },
          { id: 'ai_3', name: '衝刺花奈', charId: 'hana', basePace: 1.04, skill: 0.89 },
        ].filter((a) => a.charId !== this.charId);
        while (aiDefs.length < 3) {
          aiDefs.push({ id: 'ai_k', name: '鐵道阿凱', charId: 'kai', basePace: 1.01, skill: 0.92 });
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
            distance: 0,
            score: 0,
            alive: true,
            finished: false,
            finishTime: null,
            stumbleCd: 0,
            jumpPhase: 0,
          });
        });
      }

      this.playerMesh.group.position.set(0, 0, 0);
      this.guardMesh.group.position.set(0, 0, 3.6);
      this.renderer.render(this.scene, this.camera);
    }

    buildFinishArch() {
      const g = new THREE.Group();
      const postMat = new THREE.MeshLambertMaterial({ color: 0xe53935 });
      const pL = new THREE.Mesh(new THREE.BoxGeometry(0.6, 8, 0.6), postMat);
      pL.position.set(-5.2, 4, 0);
      const pR = new THREE.Mesh(new THREE.BoxGeometry(0.6, 8, 0.6), postMat);
      pR.position.set(5.2, 4, 0);

      // Checkered banner canvas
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
      ctx.fillRect(150, 26, 212, 76);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 44px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('FINISH', 256, 65);

      const banner = new THREE.Mesh(
        new THREE.BoxGeometry(11, 2.2, 0.4),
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
      this.nextChunkZ += CHUNK_LEN;

      chunk.items.forEach((it) => this.createObstacleMesh(it));
      chunk.coins.forEach((c) => this.createCoinMesh(c));
      chunk.powerups.forEach((p) => this.createPowerupMesh(p));
    }

    createObstacleMesh(it) {
      const x = LANE_X[it.lane + 1];
      const zWorld = it.z; // positive forward distance
      let mesh;

      if (it.type === 'train') {
        const len = it.length || 16;
        const sideTex = it.variant === 'blue' ? this.textures.trainBlue : this.textures.trainRed;
        const roofColor = it.variant === 'blue' ? 0xdbe4ee : 0xe5dfd5;
        const mats = [
          new THREE.MeshLambertMaterial({ map: sideTex }), // +x
          new THREE.MeshLambertMaterial({ map: sideTex }), // -x
          new THREE.MeshLambertMaterial({ color: roofColor }), // +y roof
          new THREE.MeshLambertMaterial({ color: 0x333333 }), // -y
          new THREE.MeshLambertMaterial({ map: this.textures.trainFront }), // +z (faces player!)
          new THREE.MeshLambertMaterial({ map: this.textures.trainFront }), // -z
        ];
        mesh = new THREE.Mesh(new THREE.BoxGeometry(TRAIN_WIDTH, TRAIN_HEIGHT, len), mats);
        mesh.position.set(x, TRAIN_HEIGHT / 2, -(zWorld - this.distance));
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        // Subtle roof AC units for visual richness
        const acMat = new THREE.MeshLambertMaterial({ color: 0xb0bec5 });
        const ac1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.25, 2.2), acMat);
        ac1.position.set(0, TRAIN_HEIGHT / 2 + 0.12, -len * 0.28);
        const ac2 = ac1.clone();
        ac2.position.z = len * 0.28;
        mesh.add(ac1, ac2);

        this.worldGroup.add(mesh);
        this.obstacles.push({
          type: 'train',
          lane: it.lane,
          zDist: zWorld,
          length: len,
          moving: !!it.moving,
          speed: it.speed || 0,
          hornPlayed: false,
          mesh,
        });
      } else if (it.type === 'ramp') {
        const rampLen = 7.5;
        const g = new THREE.Group();
        const plank = new THREE.Mesh(
          new THREE.BoxGeometry(2.55, 0.28, rampLen),
          new THREE.MeshLambertMaterial({ color: 0xc98a4b })
        );
        const angle = Math.atan2(TRAIN_HEIGHT, rampLen);
        plank.rotation.x = angle;
        plank.position.set(0, TRAIN_HEIGHT / 2 - 0.1, 0);
        plank.castShadow = true;
        plank.receiveShadow = true;
        g.add(plank);

        // Yellow chevron stripes on ramp
        const stripeMat = new THREE.MeshLambertMaterial({ color: 0xffca28 });
        for (let s = -1; s <= 1; s++) {
          const st = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.3, 0.55), stripeMat);
          st.rotation.x = angle;
          st.position.set(0, TRAIN_HEIGHT / 2 + s * 0.85, -s * 2.0);
          g.add(st);
        }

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
        const postMat = new THREE.MeshLambertMaterial({ color: 0x546e7a });
        const pL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.25, 0.2), postMat);
        pL.position.set(-1.15, 0.62, 0);
        const pR = pL.clone();
        pR.position.x = 1.15;
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(2.55, 0.52, 0.26),
          new THREE.MeshLambertMaterial({ color: 0xf4511e })
        );
        bar.position.set(0, 1.0, 0);
        bar.castShadow = true;
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(1.8, 0.16, 0.28),
          new THREE.MeshLambertMaterial({ color: 0xffffff })
        );
        stripe.position.set(0, 1.0, 0);
        g.add(pL, pR, bar, stripe);
        g.position.set(x, 0, -(zWorld - this.distance));
        this.worldGroup.add(g);
        this.obstacles.push({
          type: 'barrier_low',
          lane: it.lane,
          zDist: zWorld,
          length: 1.0,
          mesh: g,
        });
      } else if (it.type === 'barrier_high') {
        const g = new THREE.Group();
        const postMat = new THREE.MeshLambertMaterial({ color: 0x455a64 });
        const pL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.2, 0.22), postMat);
        pL.position.set(-1.25, 1.6, 0);
        const pR = pL.clone();
        pR.position.x = 1.25;
        const sign = new THREE.Mesh(
          new THREE.BoxGeometry(2.75, 1.1, 0.3),
          new THREE.MeshLambertMaterial({ color: 0x1e88e5 })
        );
        sign.position.set(0, 2.35, 0);
        sign.castShadow = true;
        const trim = new THREE.Mesh(
          new THREE.BoxGeometry(2.78, 0.22, 0.32),
          new THREE.MeshLambertMaterial({ color: 0xffca28 })
        );
        trim.position.set(0, 1.85, 0);
        g.add(pL, pR, sign, trim);
        g.position.set(x, 0, -(zWorld - this.distance));
        this.worldGroup.add(g);
        this.obstacles.push({
          type: 'barrier_high',
          lane: it.lane,
          zDist: zWorld,
          length: 1.0,
          mesh: g,
        });
      } else if (it.type === 'barrier_tall') {
        const g = new THREE.Group();
        const wall = new THREE.Mesh(
          new THREE.BoxGeometry(2.6, 2.8, 0.5),
          new THREE.MeshLambertMaterial({ color: 0xd84315 })
        );
        wall.position.y = 1.4;
        wall.castShadow = true;
        const band = new THREE.Mesh(
          new THREE.BoxGeometry(2.64, 0.45, 0.52),
          new THREE.MeshLambertMaterial({ color: 0xffd54f })
        );
        band.position.y = 1.8;
        g.add(wall, band);
        g.position.set(x, 0, -(zWorld - this.distance));
        this.worldGroup.add(g);
        this.obstacles.push({
          type: 'barrier_tall',
          lane: it.lane,
          zDist: zWorld,
          length: 1.0,
          mesh: g,
        });
      }
    }

    createCoinMesh(c) {
      const geo = new THREE.CylinderGeometry(0.42, 0.42, 0.14, 14);
      const mat = new THREE.MeshLambertMaterial({ color: 0xffc107, emissive: 0x664400, emissiveIntensity: 0.2 });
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
        mesh,
      });
    }

    createPowerupMesh(p) {
      const colorMap = {
        jetpack: 0xe53935,
        magnet: 0x1e88e5,
        sneakers: 0x2e9e5b,
        multiplier: 0xffb300,
      };
      const g = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.62, 0),
        new THREE.MeshLambertMaterial({ color: colorMap[p.type] || 0xffb300 })
      );
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.75, 0.08, 8, 18),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      g.add(core, ring);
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
      const geo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
      const mat = new THREE.MeshBasicMaterial({ color });
      for (let i = 0; i < count; i++) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, y, z);
        this.particleGroup.add(m);
        this.particles.push({
          mesh: m,
          vx: (Math.random() - 0.5) * 8,
          vy: 2 + Math.random() * 6,
          vz: (Math.random() - 0.5) * 6,
          life: 0.45 + Math.random() * 0.25,
        });
      }
    }

    // Controls
    moveLeft() {
      if (!this.running || this.paused || this.dead || this.finished) return;
      if (this.lane > -1) {
        this.prevLane = this.lane;
        this.lane--;
        if (this.soundEnabled) window.ParkourAudio.lane();
      }
    }

    moveRight() {
      if (!this.running || this.paused || this.dead || this.finished) return;
      if (this.lane < 1) {
        this.prevLane = this.lane;
        this.lane++;
        if (this.soundEnabled) window.ParkourAudio.lane();
      }
    }

    jump() {
      if (!this.running || this.paused || this.dead || this.finished) return;
      if (this.timers.jetpack > 0) return;
      if (this.y <= this.groundY + 0.12) {
        const high = this.timers.sneakers > 0;
        this.vy = high ? 22.8 : 16.8;
        this.rolling = false;
        this.rollTimer = 0;
        if (this.soundEnabled) window.ParkourAudio.jump(high);
      }
    }

    roll() {
      if (!this.running || this.paused || this.dead || this.finished) return;
      if (this.timers.jetpack > 0) return;
      if (this.y > this.groundY + 0.15) {
        // Fast-fall slam!
        this.vy = -34;
      }
      this.rolling = true;
      this.rollTimer = 0.62;
      if (this.soundEnabled) window.ParkourAudio.roll();
    }

    activateHoverboard(consumeFn = null) {
      if (!this.running || this.paused || this.dead || this.finished) return false;
      if (this.timers.hoverboard > 0) return false;
      if (consumeFn && !consumeFn()) return false;
      this.timers.hoverboard = 18;
      this.spawnBurst(this.x, this.y + 0.5, 0, 0xffb300, 14);
      if (this.soundEnabled) window.ParkourAudio.hoverboard();
      return true;
    }

    // Update online peer runner position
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
        if (!this.paused) {
          this.update(dt);
        }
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
      if (this.renderer) {
        this.renderer.dispose();
      }
    }

    handleCollision(isSideHit, obs) {
      if (this.invulnTimer > 0) return;

      // Hoverboard shield absorbs any crash and blasts nearby obstacles!
      if (this.timers.hoverboard > 0) {
        this.timers.hoverboard = 0;
        this.invulnTimer = 1.6;
        this.camShake = 0.45;
        this.spawnBurst(this.x, this.y + 1.1, 0, 0xff9800, 22);
        if (this.soundEnabled) window.ParkourAudio.shieldBreak();
        // Clear obstacles within 24m ahead
        this.obstacles.forEach((o) => {
          const dz = o.zDist - this.distance;
          if (dz > -6 && dz < 26 && o.type !== 'ramp') {
            o.cleared = true;
            o.mesh.visible = false;
          }
        });
        return;
      }

      // Side scrape stumble mechanic
      if (isSideHit && this.stumbleTimer <= 0) {
        this.lane = this.prevLane;
        this.stumbleTimer = 5.0;
        this.invulnTimer = 0.45;
        this.camShake = 0.25;
        if (this.soundEnabled) window.ParkourAudio.stumble();
        return;
      }

      // Race mode: stumble penalty instead of instant elimination so races stay thrilling
      if (this.mode === 'race' || this.mode === 'ai') {
        this.penaltyTimer = 1.4;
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

      // Fatal crash (Solo / Survival / Split-Screen)
      this.dead = true;
      this.camShake = 0.55;
      this.spawnBurst(this.x, this.y + 1.0, 0, 0xe53935, 22);
      if (this.soundEnabled) window.ParkourAudio.crash();
      if (this.callbacks.onGameOver) {
        this.callbacks.onGameOver({
          score: Math.floor(this.score),
          coins: this.runCoins,
          distance: Math.floor(this.distance),
        });
      }
    }

    update(dt) {
      if (this.dead || this.finished) {
        this.updateParticles(dt);
        return;
      }

      this.elapsedMs += dt * 1000;

      // Progressive speed ramp
      const targetBaseSpeed = Math.min(40, 21 + this.distance * 0.0065);
      let currentSpeed = targetBaseSpeed;
      if (this.timers.jetpack > 0) currentSpeed = targetBaseSpeed * 1.45;
      if (this.penaltyTimer > 0) {
        this.penaltyTimer = Math.max(0, this.penaltyTimer - dt);
        currentSpeed = targetBaseSpeed * 0.35;
      }
      this.speed += (currentSpeed - this.speed) * Math.min(1, dt * 6);

      const moveDist = this.speed * dt;
      this.distance += moveDist;

      const mult = this.timers.multiplier > 0 ? 2 : 1;
      this.score += moveDist * 1.4 * mult;

      // Decrement timers
      if (this.stumbleTimer > 0) this.stumbleTimer = Math.max(0, this.stumbleTimer - dt);
      if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
      Object.keys(this.timers).forEach((k) => {
        if (this.timers[k] > 0) this.timers[k] = Math.max(0, this.timers[k] - dt);
      });

      // Spawn ahead chunks
      while (this.nextChunkZ - this.distance < 150) {
        this.spawnNextChunk();
      }

      // Scroll textures & scenery
      this.textures.track.offset.y = -(this.distance * 0.14) % 1;
      this.textures.brick.offset.x = (this.distance * 0.08) % 1;

      this.scenery.forEach((s) => {
        s.position.z += moveDist;
        if (s.position.z > 22) s.position.z -= 196;
      });
      this.clouds.forEach((c) => {
        c.position.z += moveDist * 0.12;
        if (c.position.z > 15) c.position.z -= 140;
      });

      // Lateral lane movement
      const targetX = LANE_X[this.lane + 1];
      const dx = targetX - this.x;
      this.x += dx * Math.min(1, dt * 15);

      // Compute ground elevation from ramps and train roofs
      let surfaceY = 0;
      for (let i = 0; i < this.obstacles.length; i++) {
        const o = this.obstacles[i];
        if (o.cleared) continue;

        if (o.moving) {
          o.zDist -= o.speed * dt;
          const dzCheck = o.zDist - this.distance;
          if (!o.hornPlayed && dzCheck < 38 && dzCheck > 0 && Math.abs(o.lane - this.lane) <= 1) {
            o.hornPlayed = true;
            if (this.soundEnabled) window.ParkourAudio.trainHorn();
          }
        }

        const relZ = -(o.zDist - this.distance);
        o.mesh.position.z = relZ;

        const halfLen = o.length / 2;
        const inZ = Math.abs(relZ) < halfLen + 0.55;
        const inX = Math.abs(this.x - LANE_X[o.lane + 1]) < 1.35;

        if (o.type === 'ramp' && inX && Math.abs(relZ) < halfLen + 0.4) {
          const progress = THREE.MathUtils.clamp((halfLen - relZ) / o.length, 0, 1);
          surfaceY = Math.max(surfaceY, progress * TRAIN_HEIGHT);
        } else if (o.type === 'train' && inX && inZ) {
          if (this.y >= TRAIN_HEIGHT - 0.95) {
            surfaceY = Math.max(surfaceY, TRAIN_HEIGHT);
          }
        }
      }
      this.groundY = surfaceY;

      // Vertical physics or Jetpack flight
      if (this.timers.jetpack > 0) {
        this.y += (8.0 - this.y) * Math.min(1, dt * 8);
        this.vy = 0;
        this.rolling = false;
        // Spawn aerial coins along player's path
        this.jetpackCoinAcc += moveDist;
        if (this.jetpackCoinAcc > 3.2) {
          this.jetpackCoinAcc = 0;
          this.createCoinMesh({ lane: this.lane, z: this.distance + 26, y: 8.1 });
        }
        if (Math.random() < 0.45) {
          this.spawnBurst(this.x, this.y + 0.6, 0.5, Math.random() < 0.5 ? 0xe53935 : 0xffca28, 1);
        }
      } else {
        this.vy -= GRAVITY * dt;
        this.y += this.vy * dt;
        if (this.y <= this.groundY) {
          this.y = this.groundY;
          this.vy = 0;
        }
      }

      // Roll timer
      if (this.rolling) {
        this.rollTimer -= dt;
        if (this.rollTimer <= 0) this.rolling = false;
      }

      // Obstacle collisions (skipped during jetpack)
      if (this.timers.jetpack <= 0) {
        for (let i = 0; i < this.obstacles.length; i++) {
          const o = this.obstacles[i];
          if (o.cleared || o.type === 'ramp') continue;
          const relZ = -(o.zDist - this.distance);
          const halfLen = o.length / 2;
          const laneX = LANE_X[o.lane + 1];
          const xDist = Math.abs(this.x - laneX);

          if (xDist < 1.15 && Math.abs(relZ) < halfLen + 0.42) {
            if (o.type === 'train') {
              if (this.y < TRAIN_HEIGHT - 0.85) {
                const isSide = relZ > -halfLen + 0.9 && relZ < halfLen - 0.9;
                this.handleCollision(isSide, o);
              }
            } else if (o.type === 'barrier_low') {
              if (this.y < 1.15) {
                this.handleCollision(false, o);
              }
            } else if (o.type === 'barrier_high') {
              if (!this.rolling && this.y < 2.6) {
                this.handleCollision(false, o);
              }
            } else if (o.type === 'barrier_tall') {
              if (this.y < 2.55) {
                this.handleCollision(false, o);
              }
            }
          }
        }
      }

      // Coins update & magnet attraction
      const magnetActive = this.timers.magnet > 0;
      for (let i = this.coins.length - 1; i >= 0; i--) {
        const c = this.coins[i];
        if (c.collected) continue;
        let relZ = -(c.zDist - this.distance);
        c.mesh.rotation.y += dt * 4.2;

        if (magnetActive && relZ > -18 && relZ < 4) {
          c.x += (this.x - c.x) * Math.min(1, dt * 11);
          c.y += (this.y + 1.1 - c.y) * Math.min(1, dt * 11);
          c.zDist -= moveDist * 1.4;
          relZ = -(c.zDist - this.distance);
        }

        c.mesh.position.set(c.x, c.y, relZ);

        if (Math.abs(relZ) < 1.25 && Math.abs(c.x - this.x) < 1.25 && Math.abs(c.y - (this.y + 1.0)) < 1.35) {
          c.collected = true;
          c.mesh.visible = false;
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
        p.mesh.position.set(LANE_X[p.lane + 1], p.y + Math.sin(this.elapsedMs * 0.005) * 0.25, relZ);
        p.mesh.rotation.y += dt * 2.8;

        if (Math.abs(relZ) < 1.4 && Math.abs(LANE_X[p.lane + 1] - this.x) < 1.4 && Math.abs(p.y - (this.y + 1.0)) < 1.6) {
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

      // Animate player mesh
      this.runAnim += dt * (this.speed * 0.55);
      const pm = this.playerMesh;
      pm.group.position.set(this.x, this.y, 0);
      pm.bodyRoot.rotation.z = THREE.MathUtils.clamp(-dx * 0.14, -0.35, 0.35);
      pm.hoverboard.visible = this.timers.hoverboard > 0;
      pm.jetpack.visible = this.timers.jetpack > 0;
      pm.shadow.position.y = Math.max(0.04, this.groundY - this.y + 0.04);
      pm.shadow.scale.setScalar(Math.max(0.35, 1 - (this.y - this.groundY) * 0.12));

      if (this.rolling) {
        pm.bodyRoot.scale.set(1.08, 0.52, 1.08);
        pm.bodyRoot.position.y = -0.1;
      } else {
        pm.bodyRoot.scale.set(1, 1, 1);
        pm.bodyRoot.position.y = this.timers.hoverboard > 0 ? 0.24 : 0;
      }

      if (this.timers.jetpack > 0) {
        pm.bodyRoot.rotation.x = 0.45;
        pm.legL.rotation.x = 0.3;
        pm.legR.rotation.x = -0.2;
      } else if (this.y > this.groundY + 0.2) {
        pm.bodyRoot.rotation.x = 0.12;
        pm.legL.rotation.x = -0.5;
        pm.legR.rotation.x = 0.45;
        pm.armL.rotation.x = -0.8;
        pm.armR.rotation.x = -0.8;
      } else if (this.timers.hoverboard > 0) {
        pm.bodyRoot.rotation.x = 0;
        pm.bodyRoot.rotation.y = 0.5;
        pm.legL.rotation.x = 0;
        pm.legR.rotation.x = 0;
      } else {
        pm.bodyRoot.rotation.x = 0.08;
        pm.bodyRoot.rotation.y = 0;
        const swing = Math.sin(this.runAnim) * 0.95;
        pm.legL.rotation.x = swing;
        pm.legR.rotation.x = -swing;
        pm.armL.rotation.x = -swing * 0.85;
        pm.armR.rotation.x = swing * 0.85;
      }

      // Guard animation
      const guardTargetZ = this.stumbleTimer > 0 ? 2.5 : (this.distance < 35 ? 3.5 + this.distance * 0.16 : 11);
      this.guardMesh.group.position.z += (guardTargetZ - this.guardMesh.group.position.z) * Math.min(1, dt * 4);
      this.guardMesh.group.position.x += (this.x - this.guardMesh.group.position.x) * Math.min(1, dt * 6);
      this.guardMesh.group.visible = this.guardMesh.group.position.z < 9.5;
      const gSwing = Math.sin(this.runAnim * 1.15) * 0.8;
      this.guardMesh.legL.rotation.x = gSwing;
      this.guardMesh.legR.rotation.x = -gSwing;
      this.guardMesh.dog.position.y = Math.abs(Math.sin(this.runAnim * 1.5)) * 0.18;

      // Update finish arch position
      if (this.finishArch) {
        const archZ = -(this.targetDistance - this.distance);
        this.finishArch.position.set(0, 0, archZ);
        this.finishArch.visible = archZ > -140 && archZ < 20;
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

      // Update online peers
      for (const peer of this.peers.values()) {
        const d = peer.data;
        const relZ = -(d.distance - this.distance);
        peer.mesh.group.visible = d.alive !== false && relZ > -110 && relZ < 22;
        peer.mesh.group.position.x += ((d.x || 0) - peer.mesh.group.position.x) * Math.min(1, dt * 12);
        peer.mesh.group.position.y += ((d.y || 0) - peer.mesh.group.position.y) * Math.min(1, dt * 12);
        peer.mesh.group.position.z += (relZ - peer.mesh.group.position.z) * Math.min(1, dt * 12);
        peer.anim += dt * 14;
        const s = Math.sin(peer.anim) * 0.85;
        peer.mesh.legL.rotation.x = s;
        peer.mesh.legR.rotation.x = -s;
        peer.mesh.armL.rotation.x = -s * 0.8;
        peer.mesh.armR.rotation.x = s * 0.8;
      }

      // Update AI racers
      if (this.aiRacers.length > 0) {
        this.updateAIRacers(dt);
      }

      // Update particles
      this.updateParticles(dt);

      // Camera smooth follow
      const camX = this.x * 0.58 + (this.camShake > 0 ? (Math.random() - 0.5) * this.camShake : 0);
      const camY = (this.timers.jetpack > 0 ? 11.4 : 5.3 + this.y * 0.62) + (this.camShake > 0 ? (Math.random() - 0.5) * this.camShake : 0);
      this.camShake = Math.max(0, this.camShake - dt * 1.8);
      this.camera.position.x += (camX - this.camera.position.x) * Math.min(1, dt * 8);
      this.camera.position.y += (camY - this.camera.position.y) * Math.min(1, dt * 6);
      this.camera.lookAt(this.x * 0.32, this.y + 1.8, -14);

      // HUD callback
      if (this.callbacks.onTick) {
        this.callbacks.onTick(this.getSnapshot());
      }
    }

    updateAIRacers(dt) {
      const baseSpeed = Math.min(40, 21 + this.distance * 0.0065);
      this.aiRacers.forEach((ai) => {
        if (ai.finished) return;
        let pace = ai.basePace;
        // Subtle rubber-banding so AI races stay exciting
        const gap = ai.distance - this.distance;
        if (gap > 65) pace *= 0.93;
        if (gap < -65) pace *= 1.06;

        if (ai.stumbleCd > 0) {
          ai.stumbleCd -= dt;
          pace *= 0.45;
        } else if (Math.random() < (1 - ai.skill) * dt * 0.6) {
          ai.stumbleCd = 1.1;
        }

        ai.distance += baseSpeed * pace * dt;
        ai.score += baseSpeed * pace * dt * 1.4;

        // Pick open lane ahead
        if (Math.random() < dt * 1.4) {
          ai.lane = [-1, 0, 1][Math.floor(Math.random() * 3)];
        }
        ai.x += (LANE_X[ai.lane + 1] - ai.x) * Math.min(1, dt * 8);
        ai.jumpPhase += dt * 5;
        ai.y = Math.max(0, Math.sin(ai.jumpPhase) > 0.85 ? (Math.sin(ai.jumpPhase) - 0.85) * 14 : 0);

        const relZ = -(ai.distance - this.distance);
        ai.mesh.group.visible = relZ > -110 && relZ < 22;
        ai.mesh.group.position.set(ai.x, ai.y, relZ);
        const s = Math.sin(this.elapsedMs * 0.015 + ai.basePace * 10) * 0.85;
        ai.mesh.legL.rotation.x = s;
        ai.mesh.legR.rotation.x = -s;
        ai.mesh.armL.rotation.x = -s * 0.8;
        ai.mesh.armR.rotation.x = s * 0.8;

        if (ai.distance >= this.targetDistance && !ai.finished) {
          ai.finished = true;
          ai.finishTime = Math.round(this.elapsedMs);
        }
      });
    }

    collectPowerup(type) {
      const lvl = this.upgrades[type] || 0;
      if (type === 'jetpack') this.timers.jetpack = 6.5 + lvl * 1.5;
      if (type === 'magnet') this.timers.magnet = 11 + lvl * 2.2;
      if (type === 'sneakers') this.timers.sneakers = 11 + lvl * 2.2;
      if (type === 'multiplier') this.timers.multiplier = 14 + lvl * 2.5;
      this.spawnBurst(this.x, this.y + 1.2, 0, 0x4caf50, 14);
      if (this.soundEnabled) window.ParkourAudio.powerup();
    }

    updateParticles(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.life -= dt;
        pt.mesh.position.x += pt.vx * dt;
        pt.mesh.position.y += pt.vy * dt;
        pt.mesh.position.z += pt.vz * dt;
        pt.vy -= 18 * dt;
        pt.mesh.scale.setScalar(Math.max(0.01, pt.life * 2));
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
