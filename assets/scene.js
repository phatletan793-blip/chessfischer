import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';

/**
 * ChessFischer hero — "The Thinker of Reykjavik".
 *
 * One asset: assets/model.glb, a photogrammetry sculpt of Bobby Fischer at the
 * board, palms pressed over his eyes, fingers spread up the forehead — the 1971
 * pose. The board, the pieces, the table and the chair are part of the scan, so
 * the framing has to treat it as a figure, not a head. Two more scan assets ride
 * on top of it: assets/crown.glb, a black-and-gold crown seated on the skull and
 * parented to the head pivot so it sways with it, and the fish from the mark,
 * built from primitives, circling above the crown in profile. The studio
 * (light, backdrop, scrim, dust) is primitives too.
 */

const canvas = document.querySelector('[data-scene]');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

if (canvas) {
  let renderer = null;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    canvas.remove();
    document.documentElement.classList.add('no-webgl');
  }

  if (renderer) {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x0a0c10, 0.036);

    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    camera.position.set(1.5, 2.05, 5.0);

    const lookWide = new THREE.Vector3(2.0, 1.78, 0.5);
    const lookNarrow = new THREE.Vector3(1.0, 1.78, 0.5);
    const lookAt = lookWide.clone();

    /* ------------------------------------------------------------------ */
    /* materials                                                          */
    /* ------------------------------------------------------------------ */

    /* ------------------------------------------------------------------ */
    /* studio                                                             */
    /* ------------------------------------------------------------------ */

    const bgCanvas = document.createElement('canvas');
    bgCanvas.width = 4;
    bgCanvas.height = 256;
    const bgCtx = bgCanvas.getContext('2d');
    const bgGrad = bgCtx.createLinearGradient(0, 0, 0, 256);
    bgGrad.addColorStop(0, '#24282d');
    bgGrad.addColorStop(0.5, '#13161a');
    bgGrad.addColorStop(1, '#07080a');
    bgCtx.fillStyle = bgGrad;
    bgCtx.fillRect(0, 0, 4, 256);
    const bgTex = new THREE.CanvasTexture(bgCanvas);
    bgTex.colorSpace = THREE.SRGBColorSpace;
    const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(34, 22), new THREE.MeshBasicMaterial({ map: bgTex, depthWrite: false }));
    backdrop.position.set(1.4, 3.4, -8.6);
    scene.add(backdrop);

    // Studio scrim behind the head.
    const scrimCanvas = document.createElement('canvas');
    scrimCanvas.width = 256;
    scrimCanvas.height = 256;
    const sc = scrimCanvas.getContext('2d');
    const sg = sc.createRadialGradient(128, 128, 8, 128, 128, 126);
    sg.addColorStop(0, 'rgba(150,168,190,0.30)');
    sg.addColorStop(0.5, 'rgba(58,68,82,0.12)');
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    sc.fillStyle = sg;
    sc.fillRect(0, 0, 256, 256);
    const scrim = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(scrimCanvas), transparent: true, depthWrite: false, opacity: 0.9 }));
    scrim.position.set(1.4, 3.1, -4.6);
    scrim.scale.set(8.4, 8.4, 1);
    scene.add(scrim);

    scene.add(new THREE.HemisphereLight(0x515c6b, 0x08090c, 1.0));

    const key = new THREE.DirectionalLight(0xfff2e2, 3.2);
    key.position.set(-3.4, 6.2, 5.2);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -5;
    key.shadow.camera.right = 5;
    key.shadow.camera.top = 6;
    key.shadow.camera.bottom = -3;
    key.shadow.bias = -0.0008;
    key.shadow.radius = 3;
    scene.add(key);

    const fill = new THREE.DirectionalLight(0xbcd2ea, 0.8);
    fill.position.set(5.0, 3.2, 3.2);
    scene.add(fill);

    const rim = new THREE.DirectionalLight(0xe9f2ff, 2.8);
    rim.position.set(3.0, 4.6, -4.4);
    scene.add(rim);

    const rimWarm = new THREE.DirectionalLight(0xffc987, 1.2);
    rimWarm.position.set(-4.4, 2.6, -3.2);
    scene.add(rimWarm);

    const boardSpot = new THREE.SpotLight(0xffe9c9, 26, 9, 0.6, 0.85, 1.5);
    boardSpot.position.set(1.4, 5.4, 3.6);
    boardSpot.target.position.set(1.4, 0.9, 1.7);
    scene.add(boardSpot, boardSpot.target);

    /* ------------------------------------------------------------------ */
    /* stage: table, board, pieces                                        */
    /* ------------------------------------------------------------------ */

    const stage = new THREE.Group();
    stage.position.set(2.88, -0.18, 0);
    stage.scale.setScalar(1);
    scene.add(stage);


    /* ------------------------------------------------------------------ */
    /* the fish — the mark, alive, circling the board                      */
    /* ------------------------------------------------------------------ */

    const FISH_LEN = 0.3;

    const fish = new THREE.Group();
    stage.add(fish);

    const fishPivot = new THREE.Group();
    fish.add(fishPivot);

    const fishBodyMat = new THREE.MeshStandardMaterial({
      color: 0x5fb2ce,
      metalness: 0.25,
      roughness: 0.45,
      emissive: 0x2c7f95,
      emissiveIntensity: 0.55,
      envMapIntensity: 0.8,
    });
    const fishFinMat = new THREE.MeshStandardMaterial({
      color: 0xd9a441,
      metalness: 0.75,
      roughness: 0.3,
      emissive: 0x33200a,
      emissiveIntensity: 1,
      side: THREE.DoubleSide,
      envMapIntensity: 1,
    });
    const fishEyeMat = new THREE.MeshStandardMaterial({ color: 0x0a1013, roughness: 0.4 });

    // Body: a spindle, deep through the shoulders and pinched at the tail.
    const bodyProfile = [
      [0.008, 0.00], [0.020, 0.05], [0.045, 0.12], [0.072, 0.22], [0.092, 0.33],
      [0.100, 0.45], [0.096, 0.56], [0.086, 0.66], [0.070, 0.76], [0.050, 0.85],
      [0.030, 0.92], [0.014, 0.97], [0.000, 1.00],
    ].map(([r, y]) => new THREE.Vector2(r, y));

    const bodyGeo = new THREE.LatheGeometry(bodyProfile, 22);
    bodyGeo.translate(0, -0.5, 0);
    const fishBody = new THREE.Mesh(bodyGeo, fishBodyMat);
    fishBody.rotation.z = -Math.PI / 2;
    // After that rotation: +X is length, +Y is height, +Z is width.
    fishBody.scale.set(FISH_LEN, FISH_LEN, FISH_LEN * 0.42);
    fishBody.castShadow = true;
    fishPivot.add(fishBody);

    /** Extruded fin from points in the vertical plane, so it catches an edge. */
    const finMesh = (points, thickness) => {
      const shape = new THREE.Shape();
      points.forEach(([x, y], index) => {
        if (index === 0) shape.moveTo(x * FISH_LEN, y * FISH_LEN);
        else shape.lineTo(x * FISH_LEN, y * FISH_LEN);
      });
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: thickness * FISH_LEN,
        bevelEnabled: true,
        bevelThickness: thickness * FISH_LEN * 0.4,
        bevelSize: thickness * FISH_LEN * 0.5,
        bevelSegments: 2,
        curveSegments: 6,
      });
      geo.translate(0, 0, -thickness * FISH_LEN * 0.5);
      const mesh = new THREE.Mesh(geo, fishFinMat);
      mesh.castShadow = true;
      return mesh;
    };

    const tail = new THREE.Group();
    tail.position.x = -FISH_LEN * 0.46;
    tail.add(finMesh([
      [0.02, 0.03], [-0.10, 0.16], [-0.21, 0.195], [-0.18, 0.06],
      [-0.21, -0.17], [-0.10, -0.155], [0.02, -0.03],
    ], 0.035));
    fishPivot.add(tail);

    fishPivot.add(finMesh([
      [-0.06, 0.085], [0.06, 0.20], [0.20, 0.155], [0.28, 0.055],
    ], 0.022));

    fishPivot.add(finMesh([
      [0.02, -0.085], [0.14, -0.16], [0.22, -0.05],
    ], 0.02));

    const pectoralGeo = new THREE.CircleGeometry(FISH_LEN * 0.075, 10);
    const pectoral = new THREE.Mesh(pectoralGeo, fishFinMat);
    pectoral.position.set(FISH_LEN * 0.13, -FISH_LEN * 0.03, FISH_LEN * 0.045);
    pectoral.rotation.set(-0.6, 0.4, 0.15);
    pectoral.castShadow = true;
    const pectoralFar = pectoral.clone();
    pectoralFar.position.z = -FISH_LEN * 0.045;
    pectoralFar.rotation.set(0.6, -0.4, 0.15);
    fishPivot.add(pectoral, pectoralFar);

    const eyeRingGeo = new THREE.TorusGeometry(FISH_LEN * 0.028, FISH_LEN * 0.007, 8, 14);
    const eyeRing = new THREE.Mesh(eyeRingGeo, fishFinMat);
    eyeRing.position.set(FISH_LEN * 0.36, FISH_LEN * 0.025, FISH_LEN * 0.036);
    const eyeRingFar = eyeRing.clone();
    eyeRingFar.position.z = -FISH_LEN * 0.036;
    const eyeGeo = new THREE.SphereGeometry(FISH_LEN * 0.023, 10, 8);
    const eye = new THREE.Mesh(eyeGeo, fishEyeMat);
    eye.position.set(FISH_LEN * 0.36, FISH_LEN * 0.025, FISH_LEN * 0.036);
    const eyeFar = eye.clone();
    eyeFar.position.z = -FISH_LEN * 0.036;
    fishPivot.add(eyeRing, eyeRingFar, eye, eyeFar);

    // Hovering over the king's crown: a tight circle just above the hair.
    const FISH_ORBIT = { x: 0.105, y: 2.66, z: -0.085, rx: 0.3, rz: 0.24, speed: 0.5 };
    let fishYaw = 0;

    // The hero is lit from behind; the fish carries its own small key so the
    // teal never sinks into the marble.
    const fishLight = new THREE.PointLight(0x9fd8ff, 1.2, 1.4, 2);
    fishLight.position.set(0, 0.04, 0.1);
    fish.add(fishLight);

    /* ------------------------------------------------------------------ */
    /* the scan                                                           */
    /* ------------------------------------------------------------------ */

    const headPivot = new THREE.Group();
    headPivot.position.set(0, 1.62, 0.2);
    stage.add(headPivot);

    let headLoaded = false;
    new GLTFLoader().load(
      '../assets/model.glb',
      (gltf) => {
        const root = gltf.scene;
        root.updateMatrixWorld(true);
        const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
        root.scale.setScalar(1.34 / size.y);

        root.traverse((node) => {
          if (!node.isMesh) return;
          node.castShadow = true;
          node.receiveShadow = true;
          const m = node.material;
          if (!m) return;
          m.envMapIntensity = 0.5;
          if ('roughness' in m) m.roughness = Math.max(0.55, m.roughness ?? 0.6);
          if ('metalness' in m) m.metalness = 0;
        });

        headPivot.add(root);

        // Seat the bust on the pivot: measure in world space, then convert the
        // offset into the pivot's local frame so its rotation never skews it.
        scene.updateMatrixWorld(true);
        const centerWorld = new THREE.Box3().setFromObject(root).getCenter(new THREE.Vector3());
        root.position.sub(headPivot.worldToLocal(centerWorld));
        scene.updateMatrixWorld(true);

        headLoaded = true;
        document.documentElement.classList.add('head-ready');
      },
      undefined,
      () => {
        const fallback = new THREE.Mesh(
          new THREE.SphereGeometry(0.35, 24, 18),
          new THREE.MeshStandardMaterial({ color: 0x6a5a50, roughness: 0.8 }),
        );
        headPivot.add(fallback);
      },
    );


    /* ------------------------------------------------------------------ */
    /* the crown — black and gold, seated on the head                      */
    /* ------------------------------------------------------------------ */

    const CROWN = { size: 0.52, x: 0.105, y: 0.54, z: -0.285, tiltX: -0.18, tiltZ: -0.08 };

    new GLTFLoader().load(
      '../assets/crown.glb',
      (gltf) => {
        const crown = gltf.scene;
        crown.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(crown);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());

        // Normalise to a base-centred unit: x/z centred, ring resting at y = 0.
        crown.position.set(-center.x, -box.min.y, -center.z);

        const holder = new THREE.Group();
        holder.add(crown);
        holder.scale.setScalar(CROWN.size / Math.max(size.x, size.z));
        holder.position.set(CROWN.x, CROWN.y, CROWN.z);
        holder.rotation.set(CROWN.tiltX, 0, CROWN.tiltZ);
        holder.traverse((node) => {
          if (!node.isMesh) return;
          node.castShadow = true;
          node.receiveShadow = true;
        });

        // Parented to the pivot so it rides the same sway as the head.
        headPivot.add(holder);
        document.documentElement.classList.add('crown-ready');
      },
      undefined,
      () => {},
    );

    /* ------------------------------------------------------------------ */
    /* dust                                                              */
    /* ------------------------------------------------------------------ */

    const dustCount = 220;
    const positions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 14;
      positions[i * 3 + 1] = Math.random() * 5.4;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 9 - 1;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
      color: 0xf1d7a6, size: 0.014, transparent: true, opacity: 0.32, depthWrite: false,
    }));
    scene.add(dust);

    /* ------------------------------------------------------------------ */
    /* interaction                                                        */
    /* ------------------------------------------------------------------ */

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    window.addEventListener('pointermove', (event) => {
      pointer.tx = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.ty = (event.clientY / window.innerHeight) * 2 - 1;
    }, { passive: true });

    let scrollProgress = 0;
    const readScroll = () => { scrollProgress = Math.min(1, Math.max(0, window.scrollY / (window.innerHeight * 1.2))); };
    window.addEventListener('scroll', readScroll, { passive: true });
    readScroll();

    const layout = { narrow: false };
    const base = { x: 1.5, z: 5.0 };
    const resize = () => {
      const width = canvas.clientWidth || window.innerWidth;
      const height = canvas.clientHeight || window.innerHeight;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();

      const narrow = width < 760;
      if (narrow !== layout.narrow) {
        layout.narrow = narrow;
        stage.position.set(narrow ? 0.62 : 2.88, narrow ? -0.16 : -0.18, 0);
        stage.scale.setScalar(narrow ? 0.8 : 1);
        base.z = narrow ? 6.6 : 5.0;
      }
    };
    new ResizeObserver(resize).observe(canvas);
    resize();

    let visible = true;
    document.addEventListener('visibilitychange', () => { visible = !document.hidden; });

    const render = (time) => {
      const t = time * 0.001;
      pointer.x += (pointer.tx - pointer.x) * 0.05;
      pointer.y += (pointer.ty - pointer.y) * 0.05;

      // A seated man breathing, not a turntable.
      headPivot.rotation.y = -0.03 + Math.sin(t * 0.26) * 0.035 + pointer.x * 0.09;
      headPivot.rotation.x = 0.02 + Math.sin(t * 0.34) * 0.008 - pointer.y * 0.02;
      headPivot.position.y = 1.62 + Math.sin(t * 0.8) * 0.008;

      // The fish keeps circling in front of the board, tail working.
      const phase = t * FISH_ORBIT.speed;
      fish.position.set(
        FISH_ORBIT.x + Math.cos(phase) * FISH_ORBIT.rx,
        FISH_ORBIT.y + Math.sin(t * 0.85) * 0.035,
        FISH_ORBIT.z + Math.sin(phase) * FISH_ORBIT.rz,
      );
      // Kept in profile: it faces the way it travels across the frame and turns
      // at the end of each pass instead of spinning edge-on to the camera.
      fishYaw += ((-Math.sin(phase) >= 0 ? 0 : Math.PI) - fishYaw) * 0.05;
      fishPivot.rotation.y = fishYaw;
      fishPivot.rotation.x = Math.sin(t * 1.1) * 0.09;
      fishPivot.rotation.z = Math.sin(t * 0.9) * 0.05;
      tail.rotation.y = Math.sin(t * 7.5) * 0.36;

      dust.rotation.y = t * 0.008;
      scrim.material.opacity = 0.86 + Math.sin(t * 0.22) * 0.05;

      camera.position.x = base.x + pointer.x * 0.3;
      camera.position.y = 2.05 - pointer.y * 0.1 - scrollProgress * 0.3;
      camera.position.z = base.z + scrollProgress * 0.7;
      lookAt.copy(layout.narrow ? lookNarrow : lookWide);
      lookAt.x += pointer.x * 0.08;
      lookAt.y -= scrollProgress * 0.12;
      camera.lookAt(lookAt);

      renderer.render(scene, camera);
    };

    if (reduceMotion.matches) {
      render(1400);
      renderer.setAnimationLoop(null);
    } else {
      let raf = 0;
      const loop = (time) => {
        raf = requestAnimationFrame(loop);
        if (visible) render(time);
      };
      raf = requestAnimationFrame(loop);
      window.addEventListener('pagehide', () => cancelAnimationFrame(raf), { once: true });
    }
  }
}
