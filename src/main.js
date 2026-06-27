import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HueSaturationShader } from 'three/addons/shaders/HueSaturationShader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { VerticalPanControl, RingRotationControl, ZoomControl, PriceTagControl } from './control.js';

await document.fonts.load('24px "ThinPixel7"');

// Массив для хранения колец
const rings = [];
let lastTime = performance.now();

let autoRotate = true;
let inactivityTimer = null;
const INACTIVITY_DELAY = 30000; // 1 секунда

const RING_RADIUS = 380;          // радиус кольца (единицы)
const RINGS_COUNT = 3;             // количество колец
const MODELS_PER_RING = 16;         // моделей в одном кольце
const RING_HEIGHT_STEP = 210;       // расстояние по Y между кольцами
const BORDER_SPACING = 50;

// === HUD для отладки ===
const hud = document.createElement('div');
hud.style.position = 'fixed';
hud.style.top = '10px';
hud.style.left = '10px';
hud.style.color = 'white';
hud.style.fontFamily = 'monospace';
hud.style.fontSize = '32px';
hud.style.backgroundColor = 'rgba(0, 0, 0, 0.5)';
hud.style.padding = '8px 12px';
hud.style.borderRadius = '8px';
hud.style.pointerEvents = 'none';
// document.body.appendChild(hud);

// Сцена
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x555555);

// Камера
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 10000);
// window.camera = camera;
// camera.position.set(0, 2, 5);

// Рендерер
const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.outputEncoding = THREE.GammaEncoding;
console.log(renderer);
renderer.setSize(window.innerWidth, window.innerHeight);
// renderer.setPixelRatio(window.devicePixelRatio);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = false;

document.body.appendChild(renderer.domElement);

// Управление
const zoomControls = new ZoomControl(camera, renderer.domElement);
const panControls = new VerticalPanControl(camera, renderer.domElement, zoomControls);
const ringControls = new RingRotationControl(camera, rings, renderer.domElement, zoomControls, panControls, MODELS_PER_RING);
const priceTagControls = new PriceTagControl(camera, rings, renderer.domElement, zoomControls);
// Свет
const ambientLight = new THREE.AmbientLight(0xffffff, 3.2);
scene.add(ambientLight);

// Создаём композитор
const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

// Добавляем ColorCorrectionShader
const colorCorrectionPass = new ShaderPass(HueSaturationShader);
composer.addPass(colorCorrectionPass);

// Цилиндры: толщина, радиус, цвет
const CYLINDERS_CONFIG = {
  height: 30,               
  radius: RING_RADIUS + BORDER_SPACING,     
  color: 0xeeeeee,         
};

// Ценник: высота, ширина, цвет
const PRICE_TAG_CONFIG = {
  height: CYLINDERS_CONFIG.height,               
  width: CYLINDERS_CONFIG.height * 2,     
  color: 0xffffff,         
};

const textureLoader = new THREE.TextureLoader();

// заменено: теперь загружаем autors.json и по нему — текстуры
let textures = {};
let textureValues = [];

function configureTexture(texture) {
  if (!texture) return;
  texture.flipY = false;
  texture.generateMipmaps = true;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.LinearMipMapLinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
}

async function loadAuthorTextures() {
  const res = await fetch('/autors.json');
  if (!res.ok) throw new Error('Failed to load /autors.json');
  const data = await res.json();

  const result = {};
  for (const key of Object.keys(data)) {
    const entry = data[key];
    const displayName = entry.name || key;
    const arts = Array.isArray(entry.arts) ? entry.arts : [];
    const price = entry['price-tag'] ? textureLoader.load(`/${entry['price-tag']}`) : null;

    // если нет изображений — пропускаем
    if (arts.length === 0) continue;

    for (let i = 0; i < arts.length; i++) {
      const artFile = arts[i];
      const tex = textureLoader.load(`/${artFile}`);
      // гарантируем userData
      tex.userData = tex.userData || {};
      tex.userData.url = entry.url || null;
      tex.userData.displayName = displayName;
      tex.userData.authorKey = key;
      tex.userData.artFile = artFile;
      tex.userData.pricetag = price; // сохраняем текстуру ценника, если есть
      // уникальный ключ — author + индекс
      result[`${key}_${i}`] = tex;
    }
  }
  return result;
}

function createTextTexture(text) {
  const width = 512;
  const height = 256;
  const fontSize = 96;
  const dpr = Math.max(1, Math.floor(window.devicePixelRatio || 1));

  const canvas = document.createElement('canvas');
  // scale canvas by devicePixelRatio for crisp text on HiDPI displays
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  // keep CSS size so layout stays the same
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';

  const ctx = canvas.getContext('2d');
  // disable smoothing to keep pixel-perfect look
  ctx.imageSmoothingEnabled = false;
  // scale drawing operations back to CSS pixels
  ctx.scale(dpr, dpr);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#090088';
  ctx.font = `bold ${fontSize}px "ThinPixel7"`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const maxWidth = width - 20; // отступы по бокам
  const lineHeight = Math.round(fontSize * 0.75); // высота строки
  const words = text.split(' ');
  let lines = [];
  let currentLine = '';

  for (let word of words) {
    const testLine = currentLine ? currentLine + ' ' + word : word;
    const metrics = ctx.measureText(testLine);
    if (metrics.width > maxWidth && currentLine) {
      lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = testLine;
    }
  }
  if (currentLine) lines.push(currentLine);

  // Центрируем блок текста по вертикали
  const totalHeight = lines.length * lineHeight;
  const startY = (height - totalHeight) / 2 + lineHeight / 2;

  lines.forEach((line, i) => {
    ctx.fillText(line, width / 2, startY + i * lineHeight);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

const thin = new FontFace('ThinPixel7', 'url(/thin_pixel-7.ttf)');
thin.load().then((loadedFace) => {
  document.fonts.add(loadedFace);
}).catch((e) => console.error('Font load failed', e));

// Object.values(textures).forEach(configureTexture);
// const textureKeys = Object.keys(textures);

let mainModel = null;

const loader = new GLTFLoader();

// инициализация текстур, затем продолжение (загрузка модели и остальной логики)
loadAuthorTextures().then((loaded) => {
  textures = loaded;
  Object.values(textures).forEach(configureTexture);
  textureValues = Object.values(textures);

  // теперь можно безопасно загружать модель и использовать textureKeys/textures
  loader.load('/Toy_box.gltf', (gltf) => {
    mainModel = gltf.scene;

    const sharedCylinderGeometry = new THREE.CylinderGeometry(
      CYLINDERS_CONFIG.radius,
      CYLINDERS_CONFIG.radius,
      CYLINDERS_CONFIG.height,
      32
    );
    const sharedCylinderMaterial = new THREE.MeshLambertMaterial({
      color: 0x999999,
    });
    const sideMaterial = new THREE.MeshLambertMaterial({
      color: CYLINDERS_CONFIG.color,
    });

    const sharedPriceTagGeometry = new THREE.PlaneGeometry(PRICE_TAG_CONFIG.width, PRICE_TAG_CONFIG.height);
    const sharedPriceTagMaterial = new THREE.MeshLambertMaterial({
      color: PRICE_TAG_CONFIG.color,
      side: THREE.DoubleSide,
    });

    const modelCenter = new THREE.Box3().setFromObject(mainModel).getCenter(new THREE.Vector3());
    const materialCache = new Map();

    function getMaterialForTexture(originalMaterial, texture) {
      if (Array.isArray(originalMaterial)) {
        return originalMaterial.map((material) => getMaterialForTexture(material, texture));
      }

      const cacheKey = `${originalMaterial.uuid}|${texture.uuid}`;
      if (materialCache.has(cacheKey)) return materialCache.get(cacheKey);

      const material = originalMaterial.clone();
      if (material.map) {
        material.map = texture;
      }
      material.needsUpdate = true;
      materialCache.set(cacheKey, material);
      return material;
    }

    let modelIndex = 0;

    for (let ring = 0; ring < RINGS_COUNT; ring++) {
      const yPos = ring * RING_HEIGHT_STEP;

      const ringGroup = new THREE.Group();
      ringGroup.position.y = yPos;
      ringGroup.name = 'ring';

      const speed = ring % 2 === 0 ? 0.0002 : -0.0002;
      ringGroup.userData.rotationSpeed = speed;

      const cylinder = new THREE.Mesh(sharedCylinderGeometry, [
        sideMaterial,
        sharedCylinderMaterial,
        sharedCylinderMaterial,
      ]);
      cylinder.name = 'ring-base';
      cylinder.position.y = -CYLINDERS_CONFIG.height / 2;
      ringGroup.add(cylinder);

      for (let i = 0; i < MODELS_PER_RING; i++) {
        const model = mainModel.clone(true);
        model.name = 'ring-model';
        const angle = (i / MODELS_PER_RING) * Math.PI * 2;
        const xPos = RING_RADIUS * Math.cos(angle);
        const zPos = RING_RADIUS * Math.sin(angle);
        const texture = textureValues[modelIndex % textureValues.length];
        const autor = texture?.userData?.displayName || texture?.userData?.authorKey || '';
        modelIndex++;

        model.traverse((child) => {
          if (!child.isMesh || !child.material) return;
          if (child.material.map) {
            child.material = getMaterialForTexture(child.material, texture);
          }
        });

        model.position.sub(modelCenter);
        model.position.set(xPos, yPos / RING_HEIGHT_STEP + 0.1, zPos);
        model.rotation.y = -angle + Math.PI;
        model.userData.initialRotation = model.rotation.clone();
        ringGroup.add(model);

        const priceTagTexture = texture.userData.pricetag ? texture.userData.pricetag : createTextTexture(autor);
        priceTagTexture.magFilter = THREE.NearestFilter;
        // console.log(texture)
        const priceTagMaterial = sharedPriceTagMaterial.clone();
        priceTagMaterial.map = priceTagTexture;
        priceTagMaterial.needsUpdate = true;
        const priceTag = new THREE.Mesh(sharedPriceTagGeometry, priceTagMaterial);
        priceTag.name = 'price-tag';
        priceTag.userData.autor = autor;
        priceTag.userData.url = texture.userData.url || null;
        priceTag.userData.ring = ringGroup;
        const rotation = -angle + Math.PI;
        priceTag.rotation.y = rotation - Math.PI/2;
        priceTag.position.set(xPos + Math.cos(rotation) * -BORDER_SPACING * 1.01, yPos / RING_HEIGHT_STEP - CYLINDERS_CONFIG.height / 1.5, zPos + Math.sin(rotation) * BORDER_SPACING * 1.01);
        ringGroup.add(priceTag);
      }

      scene.add(ringGroup);
      rings.push(ringGroup);
    }

    const box = new THREE.Box3().setFromObject(scene);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);

    const fov = camera.fov * (Math.PI / 180);
    const distance = maxDim / (2 * Math.tan(fov / 2));

    camera.position.set(center.x, center.y, center.z + distance * 1.3);
    camera.lookAt(center);
    camera.target = center.clone();
  });
}).catch((err) => {
  console.error('Ошибка загрузки авторов/текстур:', err);
});

// === Добавим стержень по центру ===
const STICK_RADIUS = 20;                // толщина стержня (чем меньше — тем тоньше)
const STICK_HEIGHT = RINGS_COUNT * RING_HEIGHT_STEP + 50; // высота: 3 кольца + отступы

const stickGeometry = new THREE.CylinderGeometry(
  STICK_RADIUS,
  STICK_RADIUS,
  STICK_HEIGHT,
  32 // количество сегментов
);

const stickMaterial = new THREE.MeshStandardMaterial({
  color: 0x777777,
});

const centerStick = new THREE.Mesh(stickGeometry, stickMaterial);
centerStick.position.y = (RING_HEIGHT_STEP * (RINGS_COUNT - 1)) / 2 + 100; // центр всей конструкции по Y
scene.add(centerStick);

// Обработка изменения размера окна
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Функция сброса таймера
function resetInactivityTimer() {
  if (inactivityTimer) clearTimeout(inactivityTimer);
  inactivityTimer = setTimeout(() => {
    autoRotate = true;
  }, INACTIVITY_DELAY);
}

// Перезапуск таймера при клике/таче/движении
document.addEventListener('mousedown', () => {
  if (autoRotate) autoRotate = false;
  resetInactivityTimer();
});

document.addEventListener('mousemove', resetInactivityTimer);
document.addEventListener('touchstart', () => {
  if (autoRotate) autoRotate = false;
  resetInactivityTimer();
}, { passive: true });
document.addEventListener('touchmove', resetInactivityTimer);

const HUD_UPDATE_INTERVAL = 500; // ⚡ обновление каждые 500 мс
let hudLastUpdate = performance.now();
let _isMobile = /Mobi|Android/i.test(navigator.userAgent);
let isTMA = window.Telegram?.WebApp.platform === 'android' || window.Telegram?.WebApp.platform === 'ios';
hud.textContent = `FPS: 0 | ${window.Telegram?.WebApp.platform}`;

// === Вращение колец ===
function animate() {
  requestAnimationFrame(animate);

  const now = performance.now();
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  panControls.update(dt);
  ringControls.update(dt);
  zoomControls.update(dt);
  priceTagControls.update(dt);

  if (autoRotate) {
    rings.forEach((ringGroup) => {
      const speed = ringGroup.userData.rotationSpeed * dt * 100 || 0;
      ringGroup.rotation.y += speed;
    });
  }

  composer.render(scene, camera);

  // === Обновление HUD каждые 500 мс ===
  if (now - hudLastUpdate >= HUD_UPDATE_INTERVAL) {
    // hud.textContent = `dt: ${(dt * 1000).toFixed(2)} ms (${(1 / dt).toFixed(1)} FPS)`;
    // hud.textContent = `FPS: ${(1 / dt).toFixed(1)} | ${_isMobile ? 'Mobile' : 'Desktop'}`;
    hudLastUpdate = now;
  }
}

animate();

