# Stumble Sleep - Backend

Backend propio del juego (Node.js + Express + MongoDB). No usa nada de Stumble Luck ni Discord.

## Local

```bash
npm install
npm start
```

- Escucha en `http://127.0.0.1:3000`.
- Si no hay `MONGODB_URI`, usa MongoDB en memoria (los datos se pierden al reiniciar).

## Online (Railway / Render)

Variables de entorno:

- `MONGODB_URI` (o `MONGO_URL`): cadena de conexion de MongoDB (Atlas o MongoDB de Railway).
- `NODE_ENV=production` (o `STUMBLE_SLEEP_HOSTED=1`): escucha en `0.0.0.0` y usa el `PORT` de la plataforma.

Comando de inicio: `npm start`.

## Cliente

La URL del cliente se cambia con `../Tools/patch_client.py http://127.0.0.1:3000`.
Para la version online, pasar la URL publica del backend.
