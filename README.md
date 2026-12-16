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

- `ADMIN_KEY`: clave para la API admin (cabecera `x-admin-key`). Si no se define, al arrancar se genera una temporal y se muestra en el log.

## API admin

Todas las rutas piden la cabecera `x-admin-key: <ADMIN_KEY>`.

- `GET /admin/users?search=texto` y `GET /admin/users/:id`: listar/buscar usuarios (`id`, `username`, `gems`, `coins`, `deviceId`).
- `POST /admin/users/:id/rename` con `{"username":"NuevoNombre"}`: cambia el nombre. El color `<color=white>` se mantiene o se añade.
- `POST /admin/users/:id/gems` con `{"amount":500}`: suma gemas. Con `{"amount":20,"mode":"set"}` fija el total.
- `GET /admin/tournaments`: lista los torneos.
- `POST /admin/tournaments` con `{"name":"Copa","status":1,"icon":"url","themeColor":"#00aaff","partySize":1,"roundCount":3}`: crea un torneo (status: 0 no empezado, 1 inscripción abierta, 2 inscripción cerrada, 3 terminado, 5 en curso).
- `PATCH /admin/tournaments/:id` y `DELETE /admin/tournaments/:id`: editar o borrar un torneo.

Los cambios de nombre y gemas se ven cuando el jugador vuelve a iniciar sesión en el juego.

## Cliente

La URL del cliente se cambia con `../Tools/patch_client.py http://127.0.0.1:3000`.
Para la version online, pasar la URL publica del backend.
