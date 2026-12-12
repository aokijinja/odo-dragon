import * as THREE from 'three';
import { GLTFLoader } from './ameku-GLTFLoader.js';
import { MeshoptDecoder } from './ameku-meshopt_decoder.module.js';
import { Controller } from './ameku-mindar-image.prod.js';

const intro = document.querySelector('#intro');
const ar = document.querySelector('#ar');
const viewport = document.querySelector('#viewport');
const video = document.querySelector('#camera');
const startButton = document.querySelector('#start');
const closeButton = document.querySelector('#close');
const guide = document.querySelector('#guide');
const status = document.querySelector('#status');
const notice = document.querySelector('#notice');
const scanMessage = '「安産子育地蔵」の白い札と、その周りの石を枠に入れてください。';
let session;

function stop() {
  const current = session;
  session = undefined;
  if (current) {
    current.abort.abort();
    current.controller?.dispose();
    current.renderer?.setAnimationLoop(null);
    current.renderer?.dispose();
    current.renderer?.forceContextLoss();
    current.renderer?.domElement.remove();
    current.stream?.getTracks().forEach(track => track.stop());
  }
  video.pause();
  video.srcObject = null;
  ar.hidden = true;
  intro.hidden = false;
  startButton.disabled = false;
}

function sizeView(current) {
  const scale = Math.max(viewport.clientWidth / current.width, viewport.clientHeight / current.height);
  const width = current.width * scale;
  const height = current.height * scale;
  video.style.width = width + 'px';
  video.style.height = height + 'px';
  current.renderer.setSize(Math.round(width), Math.round(height));
}

async function start() {
  if (session) return;
  if (!navigator.mediaDevices?.getUserMedia) {
    notice.textContent = 'iPhoneのSafariで、このページを開いてください。';
    return;
  }
  const current = { abort: new AbortController() };
  session = current;
  startButton.disabled = true;
  intro.hidden = true;
  ar.hidden = false;
  guide.hidden = true;
  status.textContent = 'カメラを準備しています。';
  closeButton.focus();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    if (current !== session) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    current.stream = stream;
    video.srcObject = stream;
    await video.play();
    if (current !== session) return;
    current.width = video.videoWidth;
    current.height = video.videoHeight;
    if (!current.width || !current.height) throw new Error('Camera dimensions unavailable');
    video.width = current.width;
    video.height = current.height;

    status.textContent = '天受久（あめく）ちゃんを読み込んでいます。';
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    current.renderer = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    viewport.append(renderer.domElement);
    sizeView(current);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    scene.add(new THREE.HemisphereLight(0xfff7ed, 0x9e9b86, 2.2));
    const key = new THREE.DirectionalLight(0xfff1db, 2.0);
    key.position.set(-1, 2, 4);
    scene.add(key);

    const anchor = new THREE.Group();
    anchor.visible = false;
    anchor.matrixAutoUpdate = false;
    scene.add(anchor);
    const markerCoordinates = new THREE.Matrix4();
    const markerMatrix = new THREE.Matrix4();
    const nextPosition = new THREE.Vector3();
    const nextRotation = new THREE.Quaternion();
    const nextScale = new THREE.Vector3();
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    let lastPoseTime = null;

    function updateMarkerPose(worldMatrix) {
      markerMatrix.fromArray(worldMatrix).multiply(markerCoordinates);
      markerMatrix.decompose(nextPosition, nextRotation, nextScale);
      const now = performance.now();
      if (lastPoseTime === null) {
        position.copy(nextPosition);
        rotation.copy(nextRotation);
        scale.copy(nextScale);
      } else {
        const dt = Math.min((now - lastPoseTime) / 1000, 0.1);
        const markerWidth = Math.abs(nextScale.x);
        const translation = position.distanceTo(nextPosition) / markerWidth;
        const angle = rotation.angleTo(nextRotation);
        // Ignore tiny pose changes while holding still. Follow deliberate movement faster.
        if (translation > 0.004) {
          position.lerp(nextPosition, 1 - Math.exp(-dt / (translation > 0.12 ? 0.065 : 0.18)));
        }
        if (angle > THREE.MathUtils.degToRad(0.35)) {
          rotation.slerp(nextRotation, 1 - Math.exp(-dt / (angle > 0.14 ? 0.075 : 0.22)));
        }
        scale.lerp(nextScale, 1 - Math.exp(-dt / 0.18));
      }
      lastPoseTime = now;
      anchor.matrix.compose(position, rotation, scale);
      anchor.matrixWorldNeedsUpdate = true;
    }

    const controller = new Controller({
      inputWidth: current.width,
      inputHeight: current.height,
      maxTrack: 1,
      warmupTolerance: 3,
      missTolerance: 12,
      onUpdate({ type, worldMatrix }) {
        if (type !== 'updateMatrix' || current !== session) return;
        const found = worldMatrix !== null;
        if (found) updateMarkerPose(worldMatrix);
        else lastPoseTime = null;
        if (found !== anchor.visible) {
          anchor.visible = found;
          guide.hidden = found;
          status.textContent = found ? '札の向かって右側に、あめくちゃんが現れました。' : scanMessage;
        }
      }
    });
    current.controller = controller;
    camera.projectionMatrix.fromArray(controller.getProjectionMatrix());
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    const signal = current.abort.signal;
    const [target, modelBytes] = await Promise.all(
      ['./ameku-shrine.mind', './ameku-no-pedestal.glb'].map(async path => {
        const response = await fetch(path, { signal });
        if (!response.ok) throw new Error('Asset unavailable: ' + path);
        return response.arrayBuffer();
      })
    );
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const model = (await loader.parseAsync(modelBytes, '')).scene;
    if (current !== session) return;
    const { dimensions: [[width, height]] } = controller.addImageTargetsFromBuffer(target);
    markerCoordinates.makeScale(width, width, width).setPosition(width / 2, height / 2, 0);

    // Marker width is the unit. Positive X is the viewer's right on the front of the stone.
    model.position.set(0.64, -0.50, 0.08);
    model.scale.setScalar(4.635);
    anchor.add(model);
    controller.dummyRun(video);
    renderer.setAnimationLoop(() => renderer.render(scene, camera));
    controller.processVideo(video);
    guide.hidden = false;
    status.textContent = scanMessage;
  } catch (error) {
    if (current !== session) return;
    stop();
    notice.textContent = ['NotAllowedError', 'SecurityError'].includes(error.name)
      ? 'カメラが許可されていません。Safariのページ設定でカメラを許可して、もう一度お試しください。'
      : 'ARを起動できませんでした。Safariでページを開き直して、もう一度お試しください。';
    console.error(error);
  }
}

startButton.addEventListener('click', start);
startButton.disabled = false;
closeButton.addEventListener('click', () => {
  stop();
  startButton.focus();
});
window.addEventListener('pagehide', stop);
window.addEventListener('resize', () => {
  if (session?.renderer) sizeView(session);
});
