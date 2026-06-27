import * as THREE from 'three';
// control.js — самописные контролы для камеры и колец

export class VerticalPanControl {
  constructor(object, domElement, zoomControl = null) {
    this.object = object;
    this.domElement = domElement;
    this.enabled = true;
    this.minY = 10;
    this.maxY = 600;
    this.moveSpeed = 0.3;
    this.minMoveSpeed = 0.05;
    this.zoomControl = zoomControl;
    this.camera = object;
    this.isMobile = /Mobi|Android/i.test(navigator.userAgent);
    this._isTGMiniApp = window.Telegram?.WebApp.platform === 'android' || 
                        window.Telegram?.WebApp.platform === 'ios';

    this._isDragging = false;
    this._lastMouseY = 0;
    this._lastTime = performance.now();

    this._onMouseDown = this._onMouseDown.bind(this);
    this._onMouseMove = this._onMouseMove.bind(this);
    this._onMouseUp = this._onMouseUp.bind(this);

    this._onTouchStart = this._onTouchStart.bind(this);
    this._onTouchMove = this._onTouchMove.bind(this);
    this._onTouchEnd = this._onTouchEnd.bind(this);

    this.connect(domElement);
  }

  connect(domElement) {
    if (domElement) this.domElement = domElement;
    if (!this.domElement) return;

    this.domElement.addEventListener('mousedown', this._onMouseDown);
    document.addEventListener('mousemove', this._onMouseMove);
    document.addEventListener('mouseup', this._onMouseUp);

    this.domElement.addEventListener('touchstart', this._onTouchStart, { passive: false });
    document.addEventListener('touchmove', this._onTouchMove, { passive: false });
    document.addEventListener('touchend', this._onTouchEnd);
  }

  disconnect() {
    if (!this.domElement) return;

    this.domElement.removeEventListener('mousedown', this._onMouseDown);
    document.removeEventListener('mousemove', this._onMouseMove);
    document.removeEventListener('mouseup', this._onMouseUp);

    this.domElement.removeEventListener('touchstart', this._onTouchStart);
    document.removeEventListener('touchmove', this._onTouchMove);
    document.removeEventListener('touchend', this._onTouchEnd);
  }

  dispose() {
    this.disconnect();
  }

  update(dt) {
    if (!this.enabled || !this._isDragging) return;

    // === Новая логика: чувствительность зависит от дистанции ===
    let speed = this.moveSpeed;
    if (this.zoomControl) {
      const currentDistance = this.camera.position.distanceTo(this.camera.target || new THREE.Vector3(0, this.camera.position.y, 0));
      const clampedDistance = Math.max(this.zoomControl.minDistance, Math.min(currentDistance, this.zoomControl.maxDistance));
      const factor = (clampedDistance - this.zoomControl.minDistance) / (this.zoomControl.maxDistance - this.zoomControl.minDistance);
      speed = this.minMoveSpeed + (this.moveSpeed - this.minMoveSpeed) * factor;
    }

    if (isNaN(speed) || !isFinite(speed)) {
      speed = this.moveSpeed;
    }

    const deltaY = this._dragDeltaY || 0; // ← используем сохранённое значение

    const sensitivity = this._isTGMiniApp ? 2.5 : this.isMobile ? 1.5 : 1.0;
    this.object.position.y -= deltaY * speed * sensitivity;
    this.object.position.y = Math.max(this.minY, Math.min(this.object.position.y, this.maxY));

    this._lastMouseY = this._currentMouseY;
    this._dragDeltaY = 0; // ← сбрасываем
  }

  _onMouseDown(e) {
    if (!this.enabled) return;
    this._isDragging = true;
    this._currentMouseY = e.clientY;
    this._lastMouseY = e.clientY;
    document.body.style.cursor = 'ns-resize';
  }

  _onMouseMove(e) {
    if (!this._isDragging) return;

    const deltaY = this._lastMouseY - e.clientY;
    this._dragDeltaY = deltaY;
    this._currentMouseY = e.clientY;
  }

  _onMouseUp() {
    this._isDragging = false;
    document.body.style.cursor = 'default';
  }

  _onTouchStart(e) {
    if (!this.enabled || e.touches.length !== 1) return;
    if (window.__isPinching) return;
    this._isDragging = true;
    this._currentMouseY = e.touches[0].clientY;
    this._lastMouseY = e.touches[0].clientY;
    e.preventDefault();
  }

  _onTouchMove(e) {
    if (e.touches.length !== 1) return;

    this._currentMouseY = e.touches[0].clientY;
    let deltaY = this._lastMouseY - this._currentMouseY;
    // защита от единовременного большого скачка (например после пинча)
    const MAX_JUMP = 80;
    if (Math.abs(deltaY) > MAX_JUMP) deltaY = Math.sign(deltaY) * MAX_JUMP;
    this._dragDeltaY = deltaY;
    this._lastMouseY = this._currentMouseY;
  }

  _onTouchEnd() {
    this._isDragging = false;
    document.body.style.cursor = 'default';
  }
}

// === Контрол вращения колец ===
export class RingRotationControl {
  constructor(camera, rings, domElement, zoomControl = null, panControl = null, modelsPerRing = 8) {
    this.camera = camera;
    this.rings = rings;
    this.domElement = domElement;
    this.enabled = true;
    this.modelRotateEnable = true;
    // Базовые скорости снижены для предсказуемого поведения
    this.rotateSpeed = 0.1;
    this.minRotateSpeed = 0.005;
    this.modelRotateSpeed = 0.6;
    this.modelsPerRing = modelsPerRing;
    this.zoomControl = zoomControl;
    this.panControl = panControl;

    this._lastClickObject = null;
    this._lastClickTime = 0;
    this._doubleClickThreshold = 300;
    this._tiltOffset = 40;

    this._isRotatingRing = false;
    this._currentRing = null;
    this._currentModel = null;
    this._dragMode = null;
    this._lastMouseX = 0;
    this._snapAnimationId = null;
    this._dt = 0;
    this._raycaster = new THREE.Raycaster();
    this._mouse = new THREE.Vector2();
    this._isTGMiniApp = window.Telegram?.WebApp.platform === 'android' || 
                        window.Telegram?.WebApp.platform === 'ios';

    this._onMouseDown = this._onMouseDown.bind(this);
    this._onMouseMove = this._onMouseMove.bind(this);
    this._onMouseUp = this._onMouseUp.bind(this);

    this._onTouchStart = this._onTouchStart.bind(this);
    this._onTouchMove = this._onTouchMove.bind(this);
    this._onTouchEnd = this._onTouchEnd.bind(this);

    this.connect(domElement);
  }

  connect(domElement) {
    if (domElement) this.domElement = domElement;
    if (!this.domElement) return;

    this.domElement.addEventListener('mousedown', this._onMouseDown);
    document.addEventListener('mousemove', this._onMouseMove);
    document.addEventListener('mouseup', this._onMouseUp);

    this.domElement.addEventListener('touchstart', this._onTouchStart, { passive: false });
    document.addEventListener('touchmove', this._onTouchMove, { passive: false });
    document.addEventListener('touchend', this._onTouchEnd);
  }

  disconnect() {
    if (!this.domElement) return;

    this.domElement.removeEventListener('mousedown', this._onMouseDown);
    document.removeEventListener('mousemove', this._onMouseMove);
    document.removeEventListener('mouseup', this._onMouseUp);

    this.domElement.removeEventListener('touchstart', this._onTouchStart);
    document.removeEventListener('touchmove', this._onTouchMove);
    document.removeEventListener('touchend', this._onTouchEnd);
  }

  dispose() {
    this.disconnect();
  }

  update(dt) {
    this._dt = dt;
  }

  _getIntersectedTarget(clientX, clientY) {
    this._mouse.set(
      (clientX / this.domElement.clientWidth) * 2 - 1,
      -(clientY / this.domElement.clientHeight) * 2 + 1
    );

    this._raycaster.setFromCamera(this._mouse, this.camera);

    const intersects = this._raycaster.intersectObjects(this.rings, true);
    for (const intersect of intersects) {
      if (intersect.object.name === 'label') continue;
      let current = intersect.object;
      while (current) {
        if (current.name === 'ring-base' || current.name === 'ring-wireframe') {
          return { type: 'ring', ring: current.parent };
        }
        if (current.name === 'ring-model') {
          return { type: 'model', model: current, ring: current.parent };
        }
        if (current.name === 'price-tag') { 
          return { type: 'price-tag', tag: current };
        }
        current = current.parent;
      }
    }
    return null;
  }

  _calcRotationSpeed() {
    let speed = this.rotateSpeed;
    if (this.zoomControl) {
      const target = this.camera.target || new THREE.Vector3(0, this.camera.position.y, 0);
      const currentDistance = this.camera.position.distanceTo(target);
      const clampedDistance = Math.max(this.zoomControl.minDistance, Math.min(currentDistance, this.zoomControl.maxDistance));
      const factor = (clampedDistance - this.zoomControl.minDistance) / (this.zoomControl.maxDistance - this.zoomControl.minDistance);
      speed = this.minRotateSpeed + (this.rotateSpeed - this.minRotateSpeed) * factor;
    }
    return isFinite(speed) ? speed : this.rotateSpeed;
  }

  _showModelBottom(model) {
    if (model.rotation.z === model.userData.initialRotation.z || 
        model.rotation.z === -Math.PI || 
        model.rotation.z === Math.PI) {
      model.rotation.z = Math.PI * -0.5;
      model.rotation.y = model.userData.initialRotation.y;
      model.rotation.x = model.userData.initialRotation.x;
      model.position.y += this._tiltOffset;
      model.position.x -= this._tiltOffset * Math.cos(model.rotation.y);
      model.position.z += this._tiltOffset * Math.sin(model.rotation.y);
      this.modelRotateEnable = false;
    } else {
      model.rotation.z = model.userData.initialRotation.z;
      model.rotation.y = model.userData.initialRotation.y;
      model.rotation.x = model.userData.initialRotation.x;
      model.position.y -= this._tiltOffset;
      model.position.x += this._tiltOffset * Math.cos(model.rotation.y);
      model.position.z -= this._tiltOffset * Math.sin(model.rotation.y);
      this.modelRotateEnable = true;
    }
  }

  _openURL(priceTag) {
    this._onMouseUp();
    this.panControl._onMouseUp();
    if (window.Telegram?.WebApp) {
      window.Telegram.WebApp.openTelegramLink(priceTag.userData.url);
    } else {
      window.open(priceTag.userData.url, '_blank');
    }
  }

  _onMouseDown(e) {
    if (!this.enabled) return;
    if (e.button !== 0 && e.button !== 1) return;

    const target = this._getIntersectedTarget(e.clientX, e.clientY);
    if (!target) return;

    if (target?.type === 'model') {
      const now = performance.now();
      if (this._lastClickObject === target.model && (now - this._lastClickTime) < this._doubleClickThreshold) {
        this._showModelBottom(target.model);
        this._lastClickObject = null;
        this._lastClickTime = 0;
      } else {
        this._lastClickObject = target.model;
        this._lastClickTime = now;
      }
    }

    this._dragMode = target.type;
    if (target.type === 'ring') {
      this._currentRing = target.ring;
      document.body.style.cursor = 'ew-resize';
    } else {
      this._currentModel = target.model;
      document.body.style.cursor = 'grab';
    }

    if (target?.type === 'price-tag') {
      this._currentRing = target.tag.userData.ring;
      const now = performance.now();
      if (this._lastClickObject === target.model && (now - this._lastClickTime) < this._doubleClickThreshold) {
        this._openURL(target.tag);
        this._lastClickObject = null;
        this._lastClickTime = 0;
      } else {
        this._lastClickObject = target.model;
        this._lastClickTime = now;
      }
    }

    this._isRotatingRing = true;
    this._lastMouseX = e.clientX;
  }

  _onMouseMove(e) {
    if (!this._isRotatingRing) return;

    const deltaX = e.clientX - this._lastMouseX;
    if (Math.abs(deltaX) < 1) return;

    const sensitivity = 2.0;
    const speed = this._calcRotationSpeed();
    if ((this._dragMode === 'ring' || this._dragMode === 'price-tag') && this._currentRing) {
      this._currentRing.rotation.y += deltaX * speed * this._dt * sensitivity;
    } else if (this._dragMode === 'model' && this._currentModel && this.modelRotateEnable) {
      this._currentModel.rotateY(deltaX * speed * 10 * this._dt * sensitivity);
    }

    this._lastMouseX = e.clientX;
  }

  _onMouseUp() {
    if ((this._dragMode === 'ring' || this._dragMode === 'price-tag') && this._currentRing) {
      this._snapToNearestModel(this._currentRing);
    }
    this._isRotatingRing = false;
    this._currentRing = null;
    this._currentModel = null;
    this._dragMode = null;
    document.body.style.cursor = 'default';
  }

  _onTouchStart(e) {
    if (!this.enabled || e.touches.length !== 1) return;
    if (window.__isPinching) return;

    const touch = e.touches[0];
    const target = this._getIntersectedTarget(touch.clientX, touch.clientY);
    if (!target) return;

    if (target?.type === 'model') {
      const now = performance.now();
      if (this._lastClickObject === target.model && (now - this._lastClickTime) < this._doubleClickThreshold) {
        this._showModelBottom(target.model);
        this._lastClickObject = null;
        this._lastClickTime = 0;
      } else {
        this._lastClickObject = target.model;
        this._lastClickTime = now;
      }
    }

    this._dragMode = target.type;
    if (target.type === 'ring') {
      this._currentRing = target.ring;
    } else {
      this._currentModel = target.model;
    }

    if (target?.type === 'price-tag') {
      this._currentRing = target.tag.userData.ring;
      const now = performance.now();
      if (this._lastClickObject === target.model && (now - this._lastClickTime) < this._doubleClickThreshold) {
        this._openURL(target.tag);
        this._lastClickObject = null;
        this._lastClickTime = 0;
      } else {
        this._lastClickObject = target.model;
        this._lastClickTime = now;
      }
    }

    this._isRotatingRing = true;
    this._lastMouseX = touch.clientX;
    e.preventDefault();
  }

  _onTouchMove(e) {
    if (!this._isRotatingRing || e.touches.length !== 1) return;

    const deltaX = e.touches[0].clientX - this._lastMouseX;
    if (Math.abs(deltaX) < 1) return;

    const sensitivity = this._isTGMiniApp ? 5.0 : 1.5;
    const speed = this._calcRotationSpeed();
    if ((this._dragMode === 'ring' || this._dragMode === 'price-tag') && this._currentRing) {
      this._currentRing.rotation.y += deltaX * speed * this._dt * sensitivity;
    } else if (this._dragMode === 'model' && this._currentModel && this.modelRotateEnable) {
      this._currentModel.rotateY(deltaX * speed * 10 * this._dt * sensitivity);
    }

    this._lastMouseX = e.touches[0].clientX;
    e.preventDefault();
  }

  _onTouchEnd() {
    if ((this._dragMode === 'ring' || this._dragMode === 'price-tag') && this._currentRing) {
      this._snapToNearestModel(this._currentRing);
    }
    this._isRotatingRing = false;
    this._currentRing = null;
    this._currentModel = null;
    this._dragMode = null;
    document.body.style.cursor = 'default';
  }

  _snapToNearestModel(ringGroup) {
    if (!ringGroup || !ringGroup.children) return;

    const angleStep = (2 * Math.PI) / this.modelsPerRing;
    const currentAngle = ringGroup.rotation.y % (2 * Math.PI);
    const normalizedAngle = currentAngle < 0 ? currentAngle + 2 * Math.PI : currentAngle;
    const nearestIndex = Math.round(normalizedAngle / angleStep);
    const nearestAngle = nearestIndex * angleStep;
    const diff = nearestAngle - normalizedAngle;

    const snapThreshold = angleStep / 2.5;
    const snapStrength = 0.15;

    if (this._snapAnimationId) {
      cancelAnimationFrame(this._snapAnimationId);
    }

    if (Math.abs(diff) < snapThreshold) {
      this._snapAnimationId = this._animateSnap(ringGroup, diff, snapStrength);
    }
  }

  _animateSnap(ringGroup, diff, snapStrength) {
    const currentAngle = ringGroup.rotation.y % (2 * Math.PI);
    const normalizedAngle = currentAngle < 0 ? currentAngle + 2 * Math.PI : currentAngle;
    const angleStep = (2 * Math.PI) / this.modelsPerRing;
    const nearestIndex = Math.round(normalizedAngle / angleStep);
    const nearestAngle = nearestIndex * angleStep;
    const newDiff = nearestAngle - normalizedAngle;

    if (Math.abs(newDiff) < 0.001) {
      this._snapAnimationId = null;
      return;
    }

    ringGroup.rotation.y += newDiff * snapStrength;
    this._snapAnimationId = requestAnimationFrame(() => {
      this._animateSnap(ringGroup, newDiff, snapStrength);
    });
  }

}

// === Зум камеры (колёсико + тач-зум) ===
export class ZoomControl {
  constructor(camera, domElement) {
    this.camera = camera;
    this.domElement = domElement;
    this.enabled = true;
    this.zoomSpeed = 0.2;
    this.minDistance = 500;
    this.baseMaxDistance = 800;
    this.maxDistance = this.baseMaxDistance;

    this._distance = 0;
    this._isZooming = false;
    this._startDistance = 0;
    this._direction = new THREE.Vector3();
    this._isTGMiniApp = window.Telegram?.WebApp.platform === 'android' || 
                        window.Telegram?.WebApp.platform === 'ios';

    this._onWheel = this._onWheel.bind(this);
    this._onTouchStart = this._onTouchStart.bind(this);
    this._onTouchMove = this._onTouchMove.bind(this);
    this._onTouchEnd = this._onTouchEnd.bind(this);

    this.connect(domElement);

    window.addEventListener('resize', () => this._onResize());
    this._onResize();
  }

  connect(domElement) {
    if (domElement) this.domElement = domElement;
    if (!this.domElement) return;

    this.domElement.addEventListener('wheel', this._onWheel, { passive: false });

    this.domElement.addEventListener('touchstart', this._onTouchStart, { passive: false });
    document.addEventListener('touchmove', this._onTouchMove, { passive: false });
    document.addEventListener('touchend', this._onTouchEnd);
  }

  disconnect() {
    if (!this.domElement) return;

    this.domElement.removeEventListener('wheel', this._onWheel);
    this.domElement.removeEventListener('touchstart', this._onTouchStart);
    document.removeEventListener('touchmove', this._onTouchMove);
    document.removeEventListener('touchend', this._onTouchEnd);
  }

  dispose() {
    this.disconnect();
  }

  update() {
    // Здесь не нужно
  }

  _onWheel(e) {
    if (!this.enabled) return;

    const target = this.camera.target || new THREE.Vector3(0, this.camera.position.y, 0);
    this._distance = this.camera.position.distanceTo(target);
    const newDistance = this._distance + e.deltaY * this.zoomSpeed;
    const clampedDistance = Math.max(this.minDistance, Math.min(newDistance, this.maxDistance));

    this.camera.getWorldDirection(this._direction);
    this.camera.position.addScaledVector(this._direction, this._distance - clampedDistance);

    if (this.camera.target) {
      this.camera.target.copy(this.camera.position).addScaledVector(this._direction, clampedDistance);
    }

    e.preventDefault();
  }

  _onTouchStart(e) {
    if (!this.enabled || e.touches.length !== 2) return;
    window.__isPinching = true;

    this._isZooming = true;

    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    this._prevTouchDistance = Math.hypot(dx, dy);

    e.preventDefault();
  }

  _onTouchMove(e) {
    if (!this._isZooming || e.touches.length !== 2) return;

    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const currentDistance = Math.hypot(dx, dy);
    const delta = currentDistance - this._prevTouchDistance;
    this._prevTouchDistance = currentDistance;

    const target = this.camera.target || new THREE.Vector3(0, this.camera.position.y, 0);
    const camDistance = this.camera.position.distanceTo(target);
    let sensitivity = this._isTGMiniApp ? 3 : 2;
    const newDistance = camDistance - delta * this.zoomSpeed * sensitivity;
    const clampedDistance = Math.max(this.minDistance, Math.min(newDistance, this.maxDistance));

    this.camera.getWorldDirection(this._direction);
    this.camera.position.addScaledVector(this._direction, camDistance - clampedDistance);

    if (this.camera.target) {
      this.camera.target.copy(this.camera.position).addScaledVector(this._direction, clampedDistance);
    }

    e.preventDefault();
  }

  _onTouchEnd(e) {
    if (!this._isZooming) return;
    this._isZooming = false;
    const delay = window.Telegram?.WebApp ? 200 : 50;
    setTimeout(() => { window.__isPinching = false; }, delay);
  }

  _onResize() {
    // === Если вертикальная ориентация и ширина меньше высоты — увеличиваем maxDistance ===
    const isPortrait = window.innerWidth < window.innerHeight;
    // const isMobile = window.innerWidth <= 768; // ≈ мобильные

    if (isPortrait) {
      this.maxDistance = 1500; // или 1500, как удобнее
    } else {
      this.maxDistance = this.baseMaxDistance;
    }
  }
}

export class PriceTagControl {
  constructor(camera, domElement) {
    this.camera = camera;
    this.domElement = domElement;
    this.enabled = true;

    window.addEventListener('resize', this._onResize);
  }

  dispose() {
    window.removeEventListener('resize', this._onResize);
  }

  update() {
    // Здесь не нужно
  }
}