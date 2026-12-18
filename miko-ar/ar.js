import { Box3, Group, HemisphereLight, DirectionalLight, Vector3 } from 'three';
import { MindARThree } from './vendor/mindar-three.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';

const camera = document.querySelector('#camera');
const start = document.querySelector('#start');
const stop = document.querySelector('#stop');
const intro = document.querySelector('#intro');
const status = document.querySelector('#status');
const error = document.querySelector('#error');
const scanMessage = 'おみくじ箱の文字、または稲荷鳥居の金色の猫を映してください';

function releaseCamera(ar) {
  if (!ar) return;
  ar.controller?.stopProcessVideo();
  ar.video?.srcObject?.getTracks().forEach(track => track.stop());
  ar.renderer.setAnimationLoop(null);
  ar.renderer.dispose();
  camera.replaceChildren();
}

let activeAR;
start.addEventListener('click', async () => {
  error.textContent = '';
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    error.textContent = 'SafariでHTTPSの公開URLを開いてください。';
    return;
  }
  start.disabled = true;
  start.textContent = '準備中…';
  try {
    const result = await new GLTFLoader().loadAsync('./Miko_Cat_3D.glb');
    const model = result.scene;
    const bounds = new Box3().setFromObject(model);
    const center = bounds.getCenter(new Vector3());
    const height = bounds.getSize(new Vector3()).y;
    if (!(height > 0)) throw new Error('モデルの高さを確認できません');

    const ar = new MindARThree({
      container: camera,
      imageTargetSrc: './gamachan-targets.mind',
      maxTrack: 1,
      filterMinCF: 0.001,
      filterBeta: 12,
      warmupTolerance: 5,
      missTolerance: 9,
      uiLoading: 'no',
      uiScanning: 'no',
      uiError: 'no'
    });
    activeAR = ar;
    // Index 0: original omikuji; index 1: torii pillar.
    const anchors = [ar.addAnchor(0), ar.addAnchor(1)];
    const cat = new Group();
    model.position.sub(new Vector3(center.x, bounds.min.y, center.z));
    cat.add(model);
    cat.scale.setScalar(0.94 / height);
    cat.position.set(0, 0.39, 0.12);
    anchors[0].group.add(cat);

    ar.scene.add(new HemisphereLight(0xfff4e6, 0xb9a7a6, 1.65));
    const light = new DirectionalLight(0xfff8ef, 1.25);
    light.position.set(-2, 3, 4);
    ar.scene.add(light);

    const updateStatus = () => {
      const visible = anchors.some(anchor => anchor.visible);
      status.hidden = visible;
      document.body.dataset.tracking = visible ? 'found' : 'lost';
    };
    anchors.forEach((anchor, index) => {
      anchor.onTargetFound = () => {
        anchor.group.add(cat);
        cat.position.set(0, index === 0 ? 0.39 : 0.48, 0.12);
        updateStatus();
      };
      anchor.onTargetLost = updateStatus;
    });
    await ar.start();
    intro.hidden = true;
    status.textContent = scanMessage;
    status.hidden = anchors.some(anchor => anchor.visible);
    stop.hidden = false;
    ar.renderer.setAnimationLoop(() => ar.renderer.render(ar.scene, ar.camera));
  } catch (problem) {
    console.error(problem);
    releaseCamera(activeAR);
    activeAR = undefined;
    error.textContent = problem?.name === 'NotAllowedError'
      ? 'Safariでカメラの使用を許可してから、もう一度お試しください。'
      : 'ARを起動できませんでした。カメラの許可と公開先のファイルをご確認ください。';
  } finally {
    start.disabled = false;
    start.textContent = 'カメラを起動';
  }
});
start.dataset.ready = 'true';
stop.addEventListener('click', () => location.reload());
window.addEventListener('pagehide', event => {
  releaseCamera(activeAR);
  activeAR = undefined;
  if (event.persisted) {
    intro.hidden = false;
    status.hidden = true;
    stop.hidden = true;
  }
});
