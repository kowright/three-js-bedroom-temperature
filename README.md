# Bedroom Telemetry Twin

An interactive Three.js browser digital twin visualizing real-time environmental telemetry (`room_1`) for a residential bedroom model (`House_2_blend.glb`) with comfort-state color feedback, stale-sensor detection, and automatic browser fallback simulation when no MQTT WebSocket broker is connected.

See the simulation at https://threejsbedroomtemperature.netlify.app/

## Features

- **3D Scene & Camera Controls:** Renders a compressed `.glb` bedroom asset in Three.js (`OrbitControls`) with Draco and KTX2/Basis decoder support.
- **Live Telemetry & Comfort States:** Consumes `building/telemetry` messages for `room_1`, updates temperature and comfort readouts, and shifts visual state indicators across comfort thresholds (`JUST RIGHT`, `A LITTLE COLD`, `TOO COLD`).
- **Stale Telemetry Detection:** Flags `room_1` readings as stale when incoming updates stop past the timeout window (`STALE_AFTER_MS`).
- **MQTT + Browser Simulator Fallback:** Connects to `VITE_MQTT_URL` over WebSockets when configured (and allowed on the current protocol), or automatically runs a local browser temperature simulator when `VITE_MQTT_URL` is unset or blocked by HTTPS mixed-content rules.

## Local Development

1. **Install dependencies:**
```bash
npm install
```

  2. Create `.env.local` if connecting to a local WebSocket-enabled Mosquitto broker:
```
VITE_MQTT_URL=ws://127.0.0.1:9001

```
3. Command to run locally
```
npm run build
npm run preview

```


<img width="1393" height="907" alt="threejslivetoocold" src="https://github.com/user-attachments/assets/21777ec6-8e56-4463-89c9-825619c2e546" />

