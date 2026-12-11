import * as THREE from 'three';
import mqtt from 'mqtt';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const BROKER_URL = import.meta.env.VITE_MQTT_URL || '';
//const BROKER_URL = '';
const TOPIC = 'building/telemetry';
const MODEL_URL = '/models/House_2_blend.glb';

let targetScale = 1.0;
let spinSpeed = 0.01;

let temperatureValue = "NO DATA";
const TEMP_WARNING_F = 70;
const TEMP_CRITICAL_F = 60;
let temperatureComfort = "NO DATA";

let roomTargetMesh = null;

const COLOR_NORMAL = new THREE.Color(0x22c55e);
const COLOR_WARNING = new THREE.Color(0xf59e0b);
const COLOR_CRITICAL = new THREE.Color(0xef4444);
const STALE_AFTER_MS = 5000;

let lastRoomTelemetryAt = null;
let isStale = false;

let simBtnEl = null;
let simTimerId = null;


////#region Client Callbacks
//const isHttpsPage = window.location.protocol === 'https:';
//const isInsecureWs = BROKER_URL.startsWith('ws://');
//const shouldConnectMqtt = Boolean(BROKER_URL) && !(isHttpsPage && isInsecureWs);
//console.log("should connect mqtt " + shouldConnectMqtt);
//if (shouldConnectMqtt) {
//    const client = mqtt.connect(BROKER_URL, {
//        clientId: `bedroom_twin_${Math.random().toString(16).slice(2, 8)}`,
//        reconnectPeriod: 1500,
//        clean: true,
//    });

//    client.on('connect', () => {
//        console.log('Connected to MQTT over WebSockets:', BROKER_URL);
//        client.subscribe(TOPIC, (err) => {
//            if (err) {
//                console.error('Subscribe error:', err);
//            } else {
//                console.log('Subscribed to:', TOPIC);
//            }
//        });
//    });

//    client.on('message', (topic, payload) => {
//        console.log('MQTT message on', topic, ':', payload.toString());

//        try {
//            const data = JSON.parse(payload.toString());
//            if (!data || typeof data.value !== 'number') return;

//            if (data.assetId === 'room_1') {
//                const t = THREE.MathUtils.clamp((data.value - 15) / 35, 0, 1);
//                targetScale = 0.6 + t * 1.4;
//                spinSpeed = 0.005 + t * 0.04;
//                lastRoomTelemetryAt = Date.now();
//                isStale = false;
//                updateBedroomTelemetry(data.value);
//            }
//        } catch (err) {
//            console.warn('Could not parse telemetry JSON:', err);
//        }
//    });

//    client.on('error', (err) => {
//        console.error('MQTT client error:', err);
//    });
//} else {
//    console.log('Running local browser simulator (no valid MQTT broker URL for this context).');
//    startLocalSim();
//}

////#endregion

//#region Foundation
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x181c24);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(10, 10.5, 5.5);
camera.lookAt(0, 0, 0);
scene.add(camera);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 1, 0);

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

setInterval(() => {
    if (lastRoomTelemetryAt === null) return;
    if (!isStale && Date.now() - lastRoomTelemetryAt >= STALE_AFTER_MS) {
        markBedroomStale();
    }
}, 500);

//#endregion

const cube = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 1.5, 1.5),
    //new THREE.MeshNormalMaterial()
    new THREE.MeshStandardMaterial({ color: 0x38bdf8 })
);
scene.add(cube);

//#region Lights
// const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
// scene.add(ambientLight);
const dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
dirLight.position.set(5, 8, 5);
scene.add(dirLight);

//#endregion

//#region GLTF
const dracoLoader = new DRACOLoader(); // reduce file size
dracoLoader.setDecoderPath('/decoders/draco/');

const ktx2Loader = new KTX2Loader(); // compress textures
ktx2Loader.setTranscoderPath('/basis/');
ktx2Loader.detectSupport(renderer);

const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(dracoLoader);
gltfLoader.setKTX2Loader(ktx2Loader);

let loadedModel = null;

gltfLoader.load(
    MODEL_URL,
    (gltf) => {
        loadedModel = gltf.scene;
        scene.add(loadedModel);

        loadedModel.traverse((child) => {
            if (child.isMesh) {
                //Clone material if shared across meshes so per-asset tinting stays isolated
                if (child.material && !Array.isArray(child.material)) {
                    child.material = child.material.clone();
                }

                const name = (child.name || '').toLowerCase();
                if (!roomTargetMesh && (name.includes('room_1') || name.includes('room1'))) {
                    roomTargetMesh = child;
                }
            }
        });

        //Fallback to first mesh if no mesh in the GLB is named room_1
        if (!roomTargetMesh && loadedModel) {
            loadedModel.traverse((child) => {
                if (!roomTargetMesh && child.isMesh) {
                    console.log("1");
                    roomTargetMesh = child;
                }
            });
        }

        console.log('Loaded GLB model:', MODEL_URL, 'Target mesh:', roomTargetMesh?.name || 'none');
    },
    undefined,
    (error) => {
        console.error('Failed to load GLB model:', error);
    }
);

//#endregion

//#region Canvases
// const canvas = document.createElement('canvas');
// const ctx = canvas.getContext('2d');
// canvas.width = 512;
// canvas.height = 128;

// ctx.fillStyle = '#ffffff';
// ctx.font = 'bold 48px sans-serif';
// ctx.textAlign = 'center';
// ctx.fillText('Live Telemetry', canvas.width / 2, canvas.height / 2);

// const texture = new THREE.CanvasTexture(canvas);
// const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true });
// const plane = new THREE.Mesh(new THREE.PlaneGeometry(4, 1), material);
// plane.position.set(0, 1.8, -6);
// camera.add(plane);

function updateBedroomTelemetry(data){
     lastRoomTelemetryAt = Date.now();
            isStale = false;
            console.log("data " + data);
   
            temperatureValue = data;
            updateTemperatureLabel(temperatureValue);
            if (data <= TEMP_CRITICAL_F) {
                cube.material.color.copy(COLOR_CRITICAL);
                temperatureComfort = "TOO COLD";
            } else if (data <= TEMP_WARNING_F) {
                cube.material.color.copy(COLOR_WARNING);
                temperatureComfort = "A LITTLE COLD";
            } else {
                cube.material.color.copy(COLOR_NORMAL);
                temperatureComfort = "JUST RIGHT";
            }
            console.log("comfort " + temperatureComfort);
            updateComfortLabel(temperatureComfort);
}

const tempCanvas = document.createElement('canvas');
const tempCtx = tempCanvas.getContext('2d');
tempCanvas.width = 512;
tempCanvas.height = 128;

const tempTexture = new THREE.CanvasTexture(tempCanvas);
const tempMaterial = new THREE.MeshBasicMaterial({ map: tempTexture, transparent: true });
const temperaturePlane = new THREE.Mesh(new THREE.PlaneGeometry(4, 1), tempMaterial);
temperaturePlane.position.set(-2.5, 6, 5);
temperaturePlane.rotateY(1.6);
scene.add(temperaturePlane);


function updateTemperatureLabel(value) {
    tempCtx.clearRect(0, 0, tempCanvas.width, tempCanvas.height);
    tempCtx.fillStyle = '#ffffff';
    tempCtx.font = 'bold 48px sans-serif';
    tempCtx.textAlign = 'center';
    tempCtx.textBaseline = 'middle';
    tempCtx.fillText(`Temp ${value}°F`, tempCanvas.width / 2, tempCanvas.height / 2);
    tempTexture.needsUpdate = true;
}

updateTemperatureLabel(temperatureValue);

const comfortCanvas = document.createElement('canvas');
const comfortCtx = comfortCanvas.getContext('2d');
comfortCanvas.width = 512;
comfortCanvas.height = 128;

const comfortTexture = new THREE.CanvasTexture(comfortCanvas);
const comfortMaterial = new THREE.MeshBasicMaterial({ map: comfortTexture, transparent: true });
const comfortPlane = new THREE.Mesh(new THREE.PlaneGeometry(4, 1), comfortMaterial);
comfortPlane.position.set(2, 3.3, 1.4);
comfortPlane.rotateY(1.6);
comfortPlane.rotateX(-1.6);
scene.add(comfortPlane);

function updateComfortLabel(value) {
    comfortCtx.clearRect(0, 0, comfortCanvas.width, comfortCanvas.height);
    comfortCtx.fillStyle = '#ffffff';
    if (value == 'TOO COLD') {
        comfortCtx.fillStyle = '#ff2c2c';
    }
    else if (value == 'A LITTLE COLD') {
        comfortCtx.fillStyle = '#ffea00';
    }
    else if(value == 'STALE'){
        comfortCtx.fillStyle = '#a9a9a9';
    }
    comfortCtx.font = 'bold 48px sans-serif';
    comfortCtx.textAlign = 'center';
    comfortCtx.textBaseline = 'middle';

    comfortCtx.fillText(`${value}`, comfortCanvas.width / 2, comfortCanvas.height / 2);
    comfortTexture.needsUpdate = true;
}

updateComfortLabel(temperatureComfort);

function markBedroomStale() {
    if (isStale) return;
    isStale = true;

    updateTemperatureLabel("--");
    updateComfortLabel('STALE');
    // Keep last temperature visible or show a dash/stale suffix as preferred:
    // setTempText('Temp: --°F');
}

//#endregion

function animate() {
    requestAnimationFrame(animate);

    //const currentScale = THREE.MathUtils.lerp(cube.scale.x, targetScale, 0.1);
    //cube.scale.setScalar(currentScale);
    cube.rotation.y += spinSpeed;

    renderer.render(scene, camera);
}
animate();

function injectRoomTemp(tempF) {
    lastRoomTelemetryAt = Date.now();
    isStale = false;
    updateBedroomTelemetry(tempF);
}

//function toggleLocalSim(buttonEl) {
//    console.log("toggle sim " + simTimerId);
//    if (simTimerId !== null) {
//        clearInterval(simTimerId);
//        simTimerId = null;
//        buttonEl.textContent = 'Start Sim';
//        return;
//    }

//    const sampleTemps = [71.5, 61.0, 55.0, 46.0];
//    let idx = 0;

//    injectRoomTemp(sampleTemps[idx]);
//    simTimerId = setInterval(() => {
//        idx = (idx + 1) % sampleTemps.length;
//        injectRoomTemp(sampleTemps[idx]);
//    }, 2000);

//    buttonEl.textContent = 'Stop Sim';
//}

function createDebugBar() {


    const bar = document.createElement('div');
    bar.id = 'twin-debug-bar';
    Object.assign(bar.style, {
        position: 'fixed',
        bottom: '32px',
        left: '16px',
        zIndex: '20',
        display: 'flex',
        gap: '8px',
        flexWrap: 'wrap',
        padding: '8px 10px',
        borderRadius: '8px',
        background: 'rgba(15, 23, 42, 0.85)',
        backdropFilter: 'blur(6px)',
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
    });

    if (BROKER_URL) {
        const cornerText = document.createElement('body');
        cornerText.textContent = "Live Telemetry Readings are being received";
        Object.assign(cornerText.style, {
            position: 'fixed',
            bottom: '0px',
            left: '10px',
            color: '#ff0000'
        });
        document.body.appendChild(cornerText);


        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'Force Stale';
        btn.addEventListener('click', () => {
            if (simTimerId !== null) {
                clearInterval(simTimerId);
                simTimerId = null;
            }
            lastRoomTelemetryAt = Date.now() - (STALE_AFTER_MS + 1000);
            markBedroomStale();
        });
        bar.appendChild(btn);

        document.body.appendChild(bar);

        return;
    }


    const presets = [
        { label: 'Just Right (71°F)', temp: 71.0 },
        { label: 'Cold (61°F)', temp:61.0 },
        { label: 'Very Cold (50°F)', temp: 50.0 },
    ];

    presets.forEach(({ label, temp }) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = label;
        btn.addEventListener('click', () => injectRoomTemp(temp));
        bar.appendChild(btn);
    });

    const staleBtn = document.createElement('button');
    staleBtn.type = 'button';
    staleBtn.textContent = 'Force Stale';
    staleBtn.addEventListener('click', () => {
        if (simTimerId !== null) {
            clearInterval(simTimerId);
            simTimerId = null;
        }
        lastRoomTelemetryAt = Date.now() - (STALE_AFTER_MS + 1000);
        markBedroomStale();
        syncSimButtonLabel();
    });
    bar.appendChild(staleBtn);

    const simBtn = document.createElement('button');
    simBtnEl = simBtn;
    simBtn.type = 'button';
    simBtn.textContent = 'Stop Sim';
    simBtn.addEventListener('click', () => toggleLocalSim(simBtn));
    bar.appendChild(simBtn);

    document.body.appendChild(bar);

    const cornerText = document.createElement('body');
    cornerText.textContent = "No live telemetry readings- temperature is looping to each status. Use buttons to force a temperature.";
    Object.assign(cornerText.style, {
        position: 'fixed',
        bottom: '0px',
        left: '10px',
        color: '#ff0000'
    });
    document.body.appendChild(cornerText);
}

createDebugBar();

//#region Deploy

//let fallbackTimerId = null;
//console.log('BROKER URL ' + BROKER_URL);
//const isHttpsPage = window.location.protocol === 'https:';
//const isInsecureWs = BROKER_URL.startsWith('ws://');

//if (BROKER_URL && !(isHttpsPage && isInsecureWs)) {
//    const client = mqtt.connect(BROKER_URL, {
//        clientId: `bedroom_twin_${Math.random().toString(16).slice(2, 8)}`,
//        reconnectPeriod: 2000,
//        clean: true,
//    });

//    client.on('connect', () => {
//        client.subscribe(TOPIC, { qos: 0 });
//    });

//    client.on('message', (_topic, payload) => {
//        handleTelemetryMessage(payload.toString());
//    });
//} else {
//    // No VITE_MQTT_URL configured (such as a standalone Netlify demo): run browser fallback
//    //startFallbackSimulator();
//    startLocalSim();
//}

//function startFallbackSimulator() {
//    if (fallbackTimerId !== null) return;

//    const sampleTemps = [71.2, 41.5, 35.4, 68.8];
//    let idx = 0;

//    const pushSample = () => {
//        const tempF = sampleTemps[idx];
//        idx = (idx + 1) % sampleTemps.length;
//        lastRoomTelemetryAt = Date.now();
//        isStale = false;
//        updateBedroomTelemetry(tempF);
//    };

//    pushSample();
//    fallbackTimerId = setInterval(pushSample, 2500);
    
//    buttonEl.textContent = 'Stop Sim';
//}

function syncSimButtonLabel() {
    if (!simBtnEl) return;
    simBtnEl.textContent = simTimerId !== null ? 'Stop Sim' : 'Start Sim';
}

function stopLocalSim() {
    if (simTimerId !== null) {
        clearInterval(simTimerId);
        simTimerId = null;
    }
    syncSimButtonLabel();
}

function startLocalSim() {
    if (simTimerId !== null) return;

    const sampleTemps = [71.5, 61.0, 50.0, 68.5];
    let idx = 0;

    injectRoomTemp(sampleTemps[idx]);
    simTimerId = setInterval(() => {
        idx = (idx + 1) % sampleTemps.length;
        injectRoomTemp(sampleTemps[idx]);
    }, 2500);

    syncSimButtonLabel();
}

function toggleLocalSim() {
    if (simTimerId !== null) {
        stopLocalSim();
    } else {
        startLocalSim();
    }
}



//#endregion

//#region Client Callbacks
const isHttpsPage = window.location.protocol === 'https:';
const isInsecureWs = BROKER_URL.startsWith('ws://');
const shouldConnectMqtt = Boolean(BROKER_URL) && !(isHttpsPage && isInsecureWs);
console.log("should connect mqtt " + shouldConnectMqtt);
if (shouldConnectMqtt) {
    const client = mqtt.connect(BROKER_URL, {
        clientId: `bedroom_twin_${Math.random().toString(16).slice(2, 8)}`,
        reconnectPeriod: 1500,
        clean: true,
    });

    client.on('connect', () => {
        console.log('Connected to MQTT over WebSockets:', BROKER_URL);
        client.subscribe(TOPIC, (err) => {
            if (err) {
                console.error('Subscribe error:', err);
            } else {
                console.log('Subscribed to:', TOPIC);
            }
        });
    });

    client.on('message', (topic, payload) => {
        console.log('MQTT message on', topic, ':', payload.toString());

        try {
            const data = JSON.parse(payload.toString());
            if (!data || typeof data.value !== 'number') return;

            if (data.assetId === 'room_1') {
                const t = THREE.MathUtils.clamp((data.value - 15) / 35, 0, 1);
                targetScale = 0.6 + t * 1.4;
                spinSpeed = 0.005 + t * 0.04;
                lastRoomTelemetryAt = Date.now();
                isStale = false;
                updateBedroomTelemetry(data.value);
            }
        } catch (err) {
            console.warn('Could not parse telemetry JSON:', err);
        }
    });

    client.on('error', (err) => {
        console.error('MQTT client error:', err);
    });
} else {
    console.log('Running local browser simulator (no valid MQTT broker URL for this context).');
    startLocalSim();
}

//#endregion

// import * as THREE from 'three';
// import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
// import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
// import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
// import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

// const scene = new THREE.Scene();
// scene.background = new THREE.Color(0x141820);

// const camera = new THREE.PerspectiveCamera(
//     60,
//     window.innerWidth / window.innerHeight,
//     0.1,
//     1000
// );
// camera.position.set(10, 8, 12);

// const renderer = new THREE.WebGLRenderer({ antialias: true });
// renderer.setSize(window.innerWidth, window.innerHeight);
// renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
// document.body.appendChild(renderer.domElement);

// const controls = new OrbitControls(camera, renderer.domElement);
// controls.enableDamping = true;
// controls.target.set(0, 1, 0);

// Basic lighting so PBR materials from the GLB are clearly visible
// scene.add(new THREE.AmbientLight(0xffffff, 0.7));
// const dirLight = new THREE.DirectionalLight(0xffffff, 1.4);
// dirLight.position.set(12, 20, 10);
// scene.add(dirLight);

// Configure Draco + Basis/KTX2 loaders
// const loadingManager = new THREE.LoadingManager();
// const dracoLoader = new DRACOLoader(loadingManager);
// dracoLoader.setDecoderPath('/decoders/draco/');

// const ktx2Loader = new KTX2Loader(loadingManager);
// ktx2Loader.setTranscoderPath('/decoders/basis/');
// ktx2Loader.detectSupport(renderer);

// const gltfLoader = new GLTFLoader(loadingManager);
// gltfLoader.setDRACOLoader(dracoLoader);
// gltfLoader.setKTX2Loader(ktx2Loader);

// const assetsById = new Map();
// const selectableMeshes = [];

// function indexBuildingAssets(root) {
//     assetsById.clear();
//     selectableMeshes.length = 0;

//     root.traverse((obj) => {
//         if (obj.name) {
//             assetsById.set(obj.name, obj);
//         }
//         if (obj.isMesh) {
//             selectableMeshes.push(obj);
//         }
//     });

//     console.log('Indexed named assets:', Array.from(assetsById.keys()));
// }

// gltfLoader.load(
//     '/models/building.glb',
//     (gltf) => {
//         scene.add(gltf.scene);
//         indexBuildingAssets(gltf.scene);

//         Optional: frame the loaded scene nicely on load
//         const box = new THREE.Box3().setFromObject(gltf.scene);
//         if (!box.isEmpty()) {
//             const center = box.getCenter(new THREE.Vector3());
//             const size = box.getSize(new THREE.Vector3());
//             const maxDim = Math.max(size.x, size.y, size.z, 1);
//             controls.target.copy(center);
//             camera.position.copy(center).add(new THREE.Vector3(maxDim * 0.9, maxDim * 0.65, maxDim * 0.9));
//             controls.update();
//         }
//     },
//     (progress) => {
//         if (progress.total > 0) {
//             const pct = ((progress.loaded / progress.total) * 100).toFixed(0);
//             console.log(`GLB load progress: ${pct}%`);
//         }
//     },
//     (error) => {
//         console.error('Failed to load /models/building.glb:', error);
//     }
// );

// window.addEventListener('resize', () => {
//     camera.aspect = window.innerWidth / window.innerHeight;
//     camera.updateProjectionMatrix();
//     renderer.setSize(window.innerWidth, window.innerHeight);
// });

// window.addEventListener('beforeunload', () => {
//     dracoLoader.dispose();
//     ktx2Loader.dispose();
// });

// function animate() {
//     requestAnimationFrame(animate);
//     controls.update();
//     renderer.render(scene, camera);
// }
// animate();