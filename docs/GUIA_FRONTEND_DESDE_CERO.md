# Guía técnica del frontend de Mostra v2 (para desarrolladores PHP)

Esta guía explica **cómo está programado Mostra v2 por dentro**, enfocándose en el **frontend**, sin asumir conocimientos previos de React, TypeScript, Vite ni Tailwind. Cada concepto se explica desde cero usando analogías directas con **PHP** (clases, POO, middlewares, servicios, repositorios, Composer) y ejemplos reales de este mismo repositorio.

---

## 1. Mapa general: cómo se divide el software

El proyecto tiene **3 programas separados** que trabajan juntos:

```mermaid
flowchart LR
    subgraph Navegador["Navegador del usuario (PC caja, tablet o móvil)"]
        FE["frontend/\nReact 19 + TypeScript + Vite\n(puerto 5173 en dev)"]
    end

    subgraph Servidor["Servidor LAN"]
        BE["backend/\nPHP 8.5 puro (API REST)\n(puerto 8000)"]
        DB[("MariaDB")]
    end

    subgraph Local["PC física de la caja"]
        PA["print-agent/\nServicio local HTTP/WebSocket\n(puerto 9100)"]
    end

    FE -- "HTTP + JSON\nAuthorization: Bearer <token>" --> BE
    BE -- "PDO (SQL)" --> DB
    FE -- "WebSocket (escáner virtual)\nHTTP (impresión)" --> PA
```

1. **`backend/` (lo que ya dominas):** PHP 8.5 puro. Recibe peticiones HTTP, aplica middlewares (`CorsMiddleware`, `RateLimitMiddleware`, etc.), llama a controladores y services, consulta MariaDB con PDO y responde **JSON**. Nunca devuelve HTML de la aplicación.
2. **`frontend/` (el foco de esta guía):** Es la aplicación visual que corre **dentro del navegador** del cliente. Dibuja botones, tablas y pantallas, valida lo básico, hace cálculos locales inmediatos y le pide/envía datos al backend en JSON.
3. **`print-agent/`:** Pequeño servicio local en la PC de caja (`http://127.0.0.1:9100`) para hablar con impresoras térmicas y recibir códigos de barras virtuales por WebSocket.

> **Nota sobre `frontend-viejo/`:** Es únicamente el prototipo anterior guardado como referencia histórica. Todo el desarrollo activo vive en `frontend/`.

---

## 2. ¿Por qué se usó Vite + React + TypeScript + Tailwind?

En el mundo del frontend moderno casi nadie escribe un solo archivo `.js` enorme a mano. Se combinan **4 piezas**, cada una con un trabajo muy concreto:

| Herramienta | Versión | ¿Qué es exactamente? | ¿Por qué la usamos en Mostra? | Equivalente mental en PHP |
| :--- | :--- | :--- | :--- | :--- |
| **React** (`react` + `react-dom`) | 19 | Librería para construir interfaces dividiendo la pantalla en piezas reutilizables (**componentes**) que se actualizan solas cuando cambian los datos. | Una caja registradora cambia datos todo el tiempo (carrito, cantidades, totales, búsquedas, modales). Con JavaScript puro tendrías que buscar cada `<div>` y actualizarlo a mano con `innerHTML`. React automatiza eso. | Un motor de plantillas (Twig/Blade), pero **vivo en el navegador** y reactivo. |
| **TypeScript** (`typescript`) | 5.7 | Es JavaScript + un sistema de **tipos estáticos** (`string`, `number`, `boolean`, `interface`). El navegador no entiende TypeScript: se verifica y convierte a JavaScript antes de ejecutarse. | En un POS hay precios, tasas, permisos y respuestas de API con muchos campos. TypeScript te avisa **mientras escribes código** si escribiste `usuario.nombre` en vez de `usuario.nombre_completo`, sin esperar a que explote en caja. | `declare(strict_types=1)` + DTOs/interfaces + PHPStan. |
| **Vite** (`vite` + `@vitejs/plugin-react`) | 6.2 | Tiene 2 trabajos: **1) Servidor de desarrollo** que traduce TSX/TS/CSS al vuelo y recarga solo el trozo que editaste sin perder lo que estabas haciendo (eso se llama **HMR**: *Hot Module Replacement*). **2) Empaquetador (*bundler*)** para producción. | Es rapidísimo (arranca en milisegundos, a diferencia de herramientas viejas como Webpack). Cuando corres `npm run build`, genera HTML/CSS/JS optimizados dentro de `frontend/dist/` listos para servirse en la red LAN. | No tiene un gemelo exacto en PHP, pero combina un servidor embebido (`php -S`) + un paso de compilación/optimización tipo `composer dump-autoload -o`. |
| **Tailwind CSS** (`@tailwindcss/vite`) | 4.1 | Framework de CSS "utilitario": en vez de inventar nombres de clases y escribir cientos de líneas en archivos `.css`, aplicas estilos pequeños directo en el elemento (`flex`, `px-4`, `bg-surface`, `rounded-lg`). | Permite mantener un diseño coherente usando nuestros tokens de color y espaciado en `src/design-system/tokens.css`, sin pelear con reglas CSS globales que se pisan entre sí. | Ninguno directo (es la capa de diseño). |
| **Fontsource** (`@fontsource-variable/*`) | 5.3 | Paquetes que traen las fuentes `Plus Jakarta Sans` y `JetBrains Mono` dentro del proyecto. | Para que la app **funcione 100% sin internet** en la red local de la tienda (no depende de Google Fonts / CDN). | Guardar tus assets en `public/` en vez de enlazarlos a otro servidor. |

### Lo que **NO** usamos (a propósito)

Esto te va a hacer la vida mucho más fácil al leer el código, porque hay **cero magia oculta** de librerías extra. Mira [package.json](../frontend/package.json):

- **NO hay `react-router-dom`:** Hay un enrutador propio de 108 líneas en [Router.tsx](../frontend/src/shared/router/Router.tsx).
- **NO hay `axios`:** Se usa `fetch()` (nativo del navegador) envuelto en [client.ts](../frontend/src/shared/api/client.ts).
- **NO hay `Redux` ni `Zustand`:** El estado global se maneja con herramientas nativas de React (`Context`).

### Los archivos de configuración en `frontend/`

| Archivo | Qué es | Equivalente en PHP |
| :--- | :--- | :--- |
| `package.json` | Lista de librerías instaladas y scripts (`dev`, `build`, `preview`). | `composer.json` |
| `package-lock.json` | Versiones exactas fijadas de cada librería y sus sub-dependencias. | `composer.lock` |
| `node_modules/` | Código de terceros descargado (no se sube a Git ni se edita). | `vendor/` |
| `vite.config.ts` | Configuración de Vite: activa el plugin de React, el de Tailwind y el puerto `5173` (`host: true` permite entrar desde otros equipos en la LAN). | Configuración del servidor web / bootstrap |
| `tsconfig.json` / `tsconfig.app.json` / `tsconfig.node.json` | Reglas estrictas de TypeScript. Fíjate en `"noEmit": true`: TypeScript **solo valida tipos**; Vite es quien genera el JS final. | `phpstan.neon` |
| `.env` / `.env.example` | Variables de entorno (`VITE_API_URL`, `VITE_PRINT_AGENT_URL`). Solo las que empiezan por `VITE_` llegan al navegador. | `backend/.env` |
| `dist/` | Carpeta generada al correr `npm run build` (`tsc -b && vite build`). Es la app lista para producción. | Build artefact / release |

> **¿Qué significa `"type": "module"` en `package.json`?** Que JavaScript usa módulos modernos (`import` / `export`), el equivalente a `use` / `namespace` en PHP.

---

## 3. La diferencia mental clave: PHP tradicional vs. SPA

En una web PHP clásica, cada clic pide una página HTML nueva al servidor:
`clic → petición HTTP → PHP arma HTML completo → el navegador borra todo y pinta la página nueva`.

En una **SPA (*Single Page Application*)** como Mostra:
1. El servidor entrega **un solo archivo HTML casi vacío** ([index.html](../frontend/index.html)):
   ```html
   <body class="bg-canvas text-ink-primary font-sans antialiased">
     <div id="root"></div>
     <script type="module" src="/src/main.tsx"></script>
   </body>
   ```
2. Ese `<script>` arranca [main.tsx](../frontend/src/main.tsx), que carga las fuentes, los estilos (`tokens.css`), el reporte global de errores y le dice a React: **"toma control del `<div id="root">` y dibuja ahí `<App />`"**.
3. Desde ese momento, **el navegador nunca vuelve a recargar el HTML completo**. Cuando navegas de `/login` a `/caja` o a `/gestion/productos`, React simplemente cambia lo que está dibujado dentro de `#root` y pide solo **datos JSON** a `backend/` (`http://127.0.0.1:8000/api/...`).

### ¿Qué es el DOM y por qué existe React?

- **DOM (*Document Object Model*):** Es el árbol de objetos en memoria que el navegador crea a partir del HTML (cada `<div>`, `<button>`, `<input>` es un nodo).
- **Virtual DOM / Reconciliación:** React mantiene una representación liviana en memoria de cómo *debería* verse la pantalla. Cuando un dato cambia (ej. agregas un producto al carrito), React vuelve a calcular ese árbol liviano, lo compara con el anterior y **solo modifica en el DOM real lo que cambió** (por ejemplo, el número del total), sin destruir ni repintar toda la pantalla.

---

## 4. Conceptos fundamentales desde cero

Aquí está el diccionario real del frontend. Cada concepto incluye su definición simple, su comparación con PHP y cómo se ve en Mostra.

### 4.1. JSX / TSX (HTML dentro de TypeScript)

Un archivo `.ts` es TypeScript puro (lógica sin interfaz, como [decimal.ts](../frontend/src/shared/utils/decimal.ts)).
Un archivo `.tsx` es TypeScript + **JSX**, una sintaxis que te deja escribir etiquetas parecidas a HTML dentro del código.

Reglas rápidas para leer TSX sin confundirse:
- **`className` en vez de `class`:** porque en JavaScript `class` es palabra reservada para POO.
- **Llaves `{ ... }`:** significan *"aquí evalúa código TypeScript"*. Como `<?= $variable ?>` en PHP.
- **Renderizado condicional:**
  - `{cargando && <Spinner />}` → si `cargando` es `true`, muestra el spinner.
  - `{usuario ? <Panel /> : <Login />}` → operador ternario normal (`if / else`).
- **Listas con `.map()` y `key`:** En PHP haces `foreach ($items as $item)`. En React haces:
  ```tsx
  {items.map((item) => (
    <div key={item.id}>{item.title}</div>
  ))}
  ```
  El atributo `key` es obligatorio en listas: le sirve a React para identificar qué fila es cuál si se agrega, borra o reordena un elemento.

---

### 4.2. Componente (Component)

**¿Qué es?** Una **función** de TypeScript (con la primera letra en mayúscula) que recibe datos y **devuelve interfaz (JSX)**.

Piensa en un componente como una **pieza de Lego reutilizable** o una vista parcial inteligente (`Button`, `Modal`, `DataTable`, o una pantalla completa como `LoginPage`).

Ejemplo real simplificado basado en [Button.tsx](../frontend/src/design-system/Button.tsx):

```tsx
export interface ButtonProps {
  variant?: 'primary' | 'secondary' | 'danger' | 'pos'; // ? = opcional
  loading?: boolean;
  children: ReactNode; // lo que va dentro de <Button>...</Button>
}

export function Button({ variant = 'primary', loading = false, children }: ButtonProps) {
  return (
    <button disabled={loading} className={VARIANT_CLASSES[variant]}>
      {loading ? <SpinnerIcon size={16} /> : null}
      <span>{children}</span>
    </button>
  );
}
```

Y luego en cualquier pantalla se usa como una etiqueta HTML propia:

```tsx
<Button variant="pos" loading={submitting}>
  Cobrar
</Button>
```

> **Equivalente en PHP:** Un `ViewComponent` / función helper de plantilla fuertemente tipada, pero capaz de tener su propia memoria y reaccionar a clics.

---

### 4.3. Props (Propiedades) y `children`

**¿Qué son las Props?** Son los **argumentos de entrada** de un componente (exactamente igual que los parámetros de una función en PHP). En el ejemplo de arriba: `variant`, `loading` y `children` son props.

Reglas importantes:
- **Son de solo lectura:** un componente hijo **no modifica** las props que recibe; solo las lee.
- **Flujo en un solo sentido (padre → hijo):** los datos bajan por props. Si el hijo necesita avisarle algo al padre (ej. "el usuario hizo clic en Guardar"), el padre le pasa una **función como prop** (ej. `onClick` o `onScan`).
- **`children`:** es una prop especial que representa **lo que pones entre la etiqueta de apertura y cierre**. Por ejemplo, en [App.tsx](../frontend/src/App.tsx):
  ```tsx
  <ToastProvider>
    <AuthProvider>
      <AppRoutes /> {/* <-- esto entra como `children` en AuthProvider */}
    </AuthProvider>
  </ToastProvider>
  ```
  A esto se le llama **composición**: envolver unos componentes dentro de otros.

---

### 4.4. Render y Re-render (por qué las variables normales no actualizan la UI)

Cuando React muestra un componente, **llama a esa función** y pinta el JSX que devuelve.
Si dentro de un componente escribes:

```tsx
// ❌ Esto NO actualiza la pantalla
let contador = 0;
function sumar() {
  contador = contador + 1;
}
```

¿Por qué falla? Porque:
1. JavaScript cambia la variable en memoria, pero **nadie le avisó a React** que debe volver a pintar la pantalla.
2. Incluso si React volviera a ejecutar la función, `let contador = 0` se reiniciaría a `0` desde cero.

Para tener memoria que **sobreviva entre ejecuciones** y **avise a React que repinte**, se usan **Hooks**.

---

### 4.5. ¿Qué es un Hook?

Un **Hook** (literalmente "gancho") es una **función especial cuyo nombre empieza por `use`** (ej. `useState`, `useEffect`, `useAuth`).

Se llama "gancho" porque permite que una función componente (que en teoría solo devuelve HTML) se **"enganche"** a superpoderes internos de React: guardar memoria, ejecutar código al abrir la pantalla, escuchar el teclado, leer datos globales, etc.

**Las 2 únicas reglas de oro de los Hooks:**
1. Se llaman **siempre en el nivel superior** del componente (nunca dentro de un `if`, un `for`, ni una función anidada).
2. Solo se llaman dentro de **componentes** o dentro de **otros Hooks personalizados**.

> **¿Por qué existe esa regla?** Porque React identifica cada hook por el **orden exacto** en que se ejecuta en cada render (1°, 2°, 3°...). Si metes un hook dentro de un `if`, el orden cambiaría entre renders y React mezclaría los valores.

---

### 4.6. Los Hooks nativos de React (con ejemplos reales de Mostra)

#### `useState` — Memoria reactiva del componente
Guarda un dato y devuelve un arreglo de 2 cosas: `[valorActual, funcionParaCambiarlo]`.
Cuando llamas a la función para cambiarlo, React **guarda el nuevo valor y vuelve a ejecutar el componente (re-render)** para actualizar la pantalla.

Ejemplo real de [LoginPage.tsx](../frontend/src/modules/auth/LoginPage.tsx):
```tsx
const [username, setUsername] = useState('');
const [showPassword, setShowPassword] = useState(false);
const [submitting, setSubmitting] = useState(false);
```
- Al principio, `username` vale `''`.
- Cuando el cajero escribe una letra, se llama a `setUsername('maria')`.
- React vuelve a ejecutar `LoginPage`, ahora con `username === 'maria'`, y actualiza el input.
- Si llamas `setSubmitting(true)`, el botón pasa automáticamente a modo `loading` y se deshabilita.

*(En `useState<QuickCashierEntry[]>(() => loadQuickCashiers())`, pasar una **función** como valor inicial hace que `localStorage` se lea **una sola vez** al abrir la pantalla, no en cada tecla.)*

---

#### `useEffect` — Efectos secundarios y ciclo de vida
¿Qué es un "efecto secundario"? Todo lo que ocurre **fuera** de calcular el JSX: pedir datos a la API, iniciar un `setInterval`, escuchar teclas (`keydown`), suscribirse a un WebSocket o actualizar `localStorage`.

Sintaxis:
```tsx
useEffect(() => {
  // 1. Código que se ejecuta DESPUÉS de pintar la pantalla
  window.addEventListener('popstate', onPopState);

  // 2. Función de limpieza (cleanup) — opcional pero crucial
  return () => {
    window.removeEventListener('popstate', onPopState);
  };
}, []); // 3. Array de dependencias
```

El **3.er argumento (array de dependencias)** decide **cuándo** se vuelve a ejecutar:
- `[]` (vacío): se ejecuta **una sola vez** cuando el componente aparece en pantalla (ej. el `bootstrap()` inicial en [AuthContext.tsx](../frontend/src/modules/auth/AuthContext.tsx) o el listener `popstate` en [Router.tsx](../frontend/src/shared/router/Router.tsx)).
- `[enabled, effectiveInterval, fetchPulse]`: se ejecuta al montar y **cada vez que cambie alguno** de esos valores (ej. en [useLiveSync.ts](../frontend/src/shared/hooks/useLiveSync.ts)).
- Sin array: se ejecuta en **todos** los renders (casi nunca se usa así).

La **función `return () => { ... }`** es la limpieza: React la ejecuta justo antes de volver a correr el efecto o cuando el componente desaparece de la pantalla. Así se cierran WebSockets, se limpian `setInterval` y se cancelan peticiones HTTP viejas para evitar fugas de memoria.

---

#### `useRef` — Una caja persistente que NO provoca re-render
Es como una propiedad privada de un objeto en PHP (`$this->timer`): guarda un valor en `.current` que **sobrevive entre renders**, pero cambiarlo **NO vuelve a pintar la pantalla**.

Se usa para 2 cosas en Mostra:
1. **Apuntar a un elemento real del HTML (DOM):** en [LoginPage.tsx](../frontend/src/modules/auth/LoginPage.tsx), `usernameRef` apunta al `<input>` del usuario para poder hacer `usernameRef.current?.focus()`.
2. **Guardar referencias internas técnicas:** en [useLiveSync.ts](../frontend/src/shared/hooks/useLiveSync.ts):
   - `prevPulseRef`: recuerda la respuesta anterior de `/api/sistema/pulso` para comparar si cambió el `hash_pulso` o la tasa BCV.
   - `inflightRef`: guarda el `AbortController` de la petición actual para poder cancelarla si llega una nueva.

---

#### `useCallback` y `useMemo` — Caché para evitar trabajo repetido
Como React vuelve a ejecutar la función del componente en cada re-render, cada función o cálculo dentro se volvería a crear.
- **`useCallback(fn, [deps])`:** guarda en memoria **la misma referencia de una función** hasta que cambie alguna dependencia. Se usa en [Router.tsx](../frontend/src/shared/router/Router.tsx) para `navigate` y en [AuthContext.tsx](../frontend/src/modules/auth/AuthContext.tsx) para `login` y `logout`.
- **`useMemo(() => calculo, [deps])`:** guarda en memoria **el resultado de un cálculo o un objeto** hasta que cambie alguna dependencia. Así, los componentes que consumen un `Context` no se re-renderizan sin motivo.

> No hacen nada mágico con la lógica: solo son optimización de referencias/cálculos (parecido a memoizar un resultado en una propiedad de un servicio en PHP durante el mismo request).

---

#### `useContext` — Leer datos compartidos globales
Sirve para acceder a un **Context** (explicado en la sección 4.8). Por ejemplo, en cualquier página puedes escribir `const { user, logout } = useAuth();` y obtener el usuario autenticado sin que nadie te lo haya pasado por props.

---

### 4.7. Custom Hooks (Hooks personalizados)

Un **Custom Hook** es simplemente **una función que tú creas**, cuyo nombre empieza por `use`, que agrupa `useState`, `useEffect`, `useRef`, etc. para **reutilizar lógica sin interfaz**.

> **Equivalente en PHP:** Es exactamente como extraer lógica repetida de un controlador hacia una **clase `Service` reutilizable**.

Custom Hooks clave en Mostra:

1. **`useLiveSync`** ([useLiveSync.ts](../frontend/src/shared/hooks/useLiveSync.ts))
   - Encapsula todo el polling a `GET /api/sistema/pulso`.
   - Sabe los intervalos por modo: `gestion` = `4 s`, `caja` = `15 s`, `public` (login) = `15 s`.
   - Pausa el polling si la pestaña está oculta (`document.visibilityState === 'visible'`) y refresca al instante cuando vuelves a la pestaña.
   - Compara `hash_pulso`, tasa BCV y hash de impuestos contra la lectura anterior para disparar callbacks solo cuando algo cambió de verdad.
2. **`useBarcodeScanner`** ([useBarcodeScanner.ts](../frontend/src/shared/scanning/useBarcodeScanner.ts))
   - Unifica **dos fuentes** de lectura en una sola interfaz:
     1. **Escáner físico USB (HID):** escucha teclas a nivel global y detecta ráfagas rápidas (`<= 50 ms` entre teclas terminadas en `Enter`) ignorando cuando estás escribiendo en un `<input>`.
     2. **Escáner virtual (WebSocket):** se conecta al `print-agent` (`ws://127.0.0.1:9100/ws`) con reconexión automática progresiva.
3. **`useAuth`** ([AuthContext.tsx](../frontend/src/modules/auth/AuthContext.tsx)) — da acceso a `user`, `branding`, `login`, `logout`.
4. **`useRouter`** ([Router.tsx](../frontend/src/shared/router/Router.tsx)) — da acceso a `pathname`, `search`, `navigate`.
5. **`useToast`** ([Toast.tsx](../frontend/src/design-system/Toast.tsx)) — permite lanzar notificaciones flotantes desde cualquier pantalla.

---

### 4.8. Context (`createContext` + `Provider`)

Imagina que necesitas el usuario autenticado en un botón que está 5 niveles adentro de la pantalla. Pasarlo como prop por 5 componentes intermedios que ni lo usan se llama *prop drilling* y es muy incómodo.

**Solución: React Context.**
1. Creas un canal con `createContext(...)`.
2. Envuelves la parte alta de la app con un `<Provider value={...}>`.
3. Cualquier componente de abajo (a 1 o a 20 niveles) lo lee con `useContext(...)`.

> **Equivalente en PHP:** Un **contenedor de Inyección de Dependencias / estado de sesión global** accesible donde lo necesites.

En [App.tsx](../frontend/src/App.tsx) puedes ver los 3 proveedores globales que envuelven toda la aplicación:

```tsx
export function App() {
  return (
    <ToastProvider>       {/* 1. Sistema de notificaciones */}
      <AuthProvider>      {/* 2. Usuario, token, branding de la tienda */}
        <RouterProvider>  {/* 3. URL actual y función navigate() */}
          <Suspense fallback={<RouteLoader />}>
            <AppRoutes /> {/* 4. Decide qué pantalla dibujar según URL y rol */}
          </Suspense>
        </RouterProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
```

Además, `AuthProvider` escucha el evento `storage` del navegador: si cierras sesión en una pestaña (ej. `/gestion`), la otra pestaña (`/caja`) también se entera y cierra sesión sola.

---

### 4.9. Routing del lado del cliente (`Router.tsx`)

En PHP tradicional, cuando el usuario visita `/gestion/productos`, el servidor web busca un controlador de ruta y responde un HTML distinto.

En Mostra, [Router.tsx](../frontend/src/shared/router/Router.tsx) hace esto en el navegador:
- Guarda `pathname` y `search` en un `useState`.
- Cuando llamas a `navigate('/gestion/productos')` (o haces clic en `<Link to="/gestion/productos">`):
  1. Cambia la barra de direcciones con `window.history.pushState(...)` (sin recargar la página).
  2. Actualiza el estado con `setLocation(...)`.
- Escucha el evento `popstate` para que los botones **Atrás / Adelante** del navegador sigan funcionando.

Y en [App.tsx](../frontend/src/App.tsx), la función `AppRoutes()` actúa como el **middleware de autenticación y RBAC visual** del frontend:
- Si `initializing` es `true` (aún validando el token con `/api/auth/me`) → muestra `<RouteLoader />`.
- Si no hay `user` → `<Redirect to="/login" />`.
- Si `user.rol_codigo === 'soporte'` → queda encerrado en `/diagnostico`.
- Si `user.rol_codigo === 'cajero'` → solo puede ver `/caja`.
- Si `user.rol_codigo === 'admin'` → accede a `/elegir-modo`, `/caja` y `/gestion/*`.

> **Recordatorio de seguridad:** Esta protección en el frontend es solo **de experiencia de usuario (UX)**. La seguridad real vive en los middlewares y servicios del backend PHP.

---

### 4.10. Code-splitting (`lazy` + `Suspense`)

En [App.tsx](../frontend/src/App.tsx) verás esto:
```tsx
const PosPage = lazy(() =>
  import('./modules/pos/PosPage').then((m) => ({ default: m.PosPage })),
);
```

¿Por qué no un `import { PosPage } from ...` normal?
- Sin `lazy`: Vite metería las 15 pantallas en un solo archivo gigante. El cajero tendría que descargar todo el código de reportes y compras aunque nunca entre ahí.
- Con `lazy`: Vite parte cada pantalla en un archivo JS pequeño (*chunk*). El navegador **solo descarga `PosPage` cuando realmente entras a `/caja`**.
- `<Suspense fallback={<RouteLoader />}>`: define qué mostrar durante los milisegundos que tarda en bajar ese archivo.

---

### 4.11. `async/await`, Promesas y `AbortController`

A diferencia de PHP (donde una petición con `cURL` bloquea el hilo hasta que responde), **JavaScript en el navegador corre en un solo hilo**. Si bloquearas el hilo esperando al servidor, la pantalla entera se congelaría (no podrías ni hacer clic ni mover el mouse).

Por eso las llamadas HTTP devuelven una **Promesa** (`Promise<T>`): *"todavía no tengo la respuesta, pero te aviso cuando llegue"*.
- `async` marca una función que devuelve una promesa.
- `await` pausa **solo esa función** (no el navegador) hasta que la promesa termine.
- **`AbortController`:** es un botón de "cancelar petición". Si el usuario cambia de pantalla antes de que responda una llamada `fetch`, llamamos `controller.abort()` en la limpieza de `useEffect` para no intentar guardar datos de una pantalla que ya se cerró.

---

## 5. Anatomía de `frontend/src/` (arquitectura por capas)

Si en tu backend PHP tienes `Controllers / Services / Repositories / Core / Middlewares`, en el frontend de Mostra tenemos esta separación exacta:

```text
frontend/src/
├── main.tsx                 # Punto de entrada (equivale a backend/public/index.php)
├── App.tsx                  # Arbol de Providers + Router de roles (middleware visual)
├── design-system/           # Sistema de diseño: piezas visuales reutilizables (solo modo claro)
│   ├── tokens.css           # Variables CSS (:root) + conexión con Tailwind (@theme)
│   ├── Button.tsx, Field.tsx, Modal.tsx, DataTable.tsx, DataCard.tsx, Toast.tsx, ...
│   └── index.ts             # Archivo "barril" que re-exporta todo en un solo import
├── shared/                  # Infraestructura compartida entre todos los módulos
│   ├── api/
│   │   ├── client.ts        # Cliente HTTP central (equivale a middleware de salida HTTP)
│   │   └── *Api.ts          # 1 archivo por módulo (authApi, salesApi, catalogApi, ...)
│   ├── router/Router.tsx    # Enrutador SPA sin librerías externas
│   ├── hooks/useLiveSync.ts # Polling inteligente contra GET /api/sistema/pulso
│   ├── scanning/            # Escáner USB (HID) + WebSocket + balanza EAN-13
│   ├── printing/            # Adaptador de impresión para print-agent
│   ├── diagnostics/         # Captura global de errores y reporte al backend
│   └── utils/               # decimal.ts (BigInt), money.ts, localeVe.ts, imageWebp.ts, banksVe.ts
└── modules/                 # Pantallas organizadas por dominio de negocio
    ├── auth/                # AuthContext, LoginPage, ModeSelectorPage
    ├── pos/                 # Caja registradora (PosPage, PaymentModal, posMath, changeSuggester)
    ├── gestion/             # Backoffice admin (Resumen, Cuadre, Productos, Ventas, Compras, etc.)
    └── setup/               # Asistente de configuración inicial (/configurar)
```

### Dos detalles de ingeniería muy importantes en `shared/`

1. **`shared/api/client.ts` es como un middleware HTTP de salida:**
   Todas las peticiones pasan por `executeFetch()` en [client.ts](../frontend/src/shared/api/client.ts). Ahí se hace en un solo lugar:
   - Se arma la URL base usando `VITE_API_URL` (por defecto `http://127.0.0.1:8000`).
   - Se adjunta automáticamente el header `Authorization: Bearer <token>` (salvo que se pase `skipAuth: true`).
   - Se aplica un timeout real con `AbortController` (`8 s` normal, `15 s` al subir archivos).
   - Se valida que el JSON siga nuestro contrato `{ ok: true, data }` o `{ ok: false, error }`.
   - Si el backend responde `401`, dispara `unauthorizedListener` (definido en `AuthContext`), que limpia la sesión y avisa *"Tu sesión venció"*.
   - Si hay errores `>= 400` inesperados o caída de red, los reporta automáticamente a `/api/sistema/errores-cliente`.

2. **Aritmética decimal exacta en `shared/utils/decimal.ts`:**
   En JavaScript los números son `IEEE 754` de punto flotante (`0.1 + 0.2 === 0.30000000000000004`). Para respetar la misma regla financiera del backend (**cero punto flotante para dinero**), [decimal.ts](../frontend/src/shared/utils/decimal.ts) escala los montos a enteros gigantes **`BigInt`** (el equivalente conceptual a `bcmath` en PHP), logrando cálculos exactos a 0 ms en caja.

---

## 6. Recorrido completo: ¿qué pasa al iniciar sesión?

Sigamos **un solo clic real** de punta a punta para ver todas las piezas en movimiento:

1. **Usuario escribe** en el formulario de [LoginPage.tsx](../frontend/src/modules/auth/LoginPage.tsx). Cada tecla actualiza `username` / `password` con `useState`.
2. **Usuario pulsa "Ingresar"**. El evento `onSubmit` llama a `login(username, password)` que vino de `useAuth()`.
3. **`AuthContext.login()`** ([AuthContext.tsx](../frontend/src/modules/auth/AuthContext.tsx)) llama a `authApi.login(...)` ([authApi.ts](../frontend/src/shared/api/authApi.ts)).
4. **`authApi.login()`** llama a `apiClient.post('/api/auth/login', { nombre_usuario, clave }, { skipAuth: true })`.
5. **`apiClient`** ([client.ts](../frontend/src/shared/api/client.ts)) ejecuta `fetch('http://127.0.0.1:8000/api/auth/login', ...)` con `method: 'POST'` y el cuerpo en JSON.
6. **Backend PHP** ([index.php](../backend/public/index.php)) recibe el request, corre middlewares, valida la clave contra MariaDB y responde `{ ok: true, data: { token, expires_in, usuario } }`.
7. **De vuelta en `AuthContext.login()`:**
   - Guarda el token con `setAuthToken(res.data.token)` (en memoria, `localStorage` y `sessionStorage` para compartirlo entre pestañas).
   - Llama a `setUser(res.data.usuario)`.
8. **React re-renderiza automáticamente** todos los componentes que usan `useAuth()`, incluido `AppRoutes()` en [App.tsx](../frontend/src/App.tsx).
9. `AppRoutes()` ve que estás en `/login` pero **ya existe `user`**, así que devuelve `<Redirect to="/elegir-modo" />` (si es `admin`), `/diagnostico` (si es `soporte`) o `/caja` (si es `cajero`).
10. `Redirect` llama a `navigate(...)` dentro de un `useEffect`. `RouterProvider` cambia la URL y actualiza `pathname`. `AppRoutes()` se vuelve a ejecutar y descarga (`lazy`) y pinta la pantalla destino.

---

## 7. Diccionario rápido: PHP ↔ Frontend Mostra

| Concepto que ya dominas en PHP | Equivalente en el frontend de Mostra |
| :--- | :--- |
| `public/index.php` (Front Controller) | `index.html` + `src/main.tsx` |
| `composer.json` / `composer.lock` / `vendor/` | `package.json` / `package-lock.json` / `node_modules/` |
| `declare(strict_types=1)` + PHPStan + DTOs | `TypeScript` (`interface`, `type`, `strict: true`) |
| `namespace` / `use` | `export` / `import` (módulos ES) |
| Plantilla Twig / Blade / parcial reutilizable | **Componente** (`.tsx`) |
| Argumentos de una función / constructor | **Props** |
| Propiedad de un objeto que cambia la vista | **`useState`** (memoria reactiva) |
| Propiedad privada que NO redibuja la vista | **`useRef`** |
| `Service` reutilizable sin vista | **Custom Hook** (`useLiveSync`, `useBarcodeScanner`, ...) |
| Contenedor de Inyección de Dependencias / sesión | **`Context` + `Provider`** (`AuthProvider`, `RouterProvider`, `ToastProvider`) |
| `Router` del backend | `src/shared/router/Router.tsx` + `AppRoutes()` en `App.tsx` |
| Middleware de Auth / Roles | Condicionales en `AppRoutes()` (`App.tsx`) |
| Cliente HTTP saliente + interceptores | `src/shared/api/client.ts` |
| Métodos de un `Repository` / cliente de API | Archivos `src/shared/api/*Api.ts` |
| `bcmath` (aritmética exacta) | `src/shared/utils/decimal.ts` (`BigInt`) |
| `cURL` síncrono (bloquea) | `fetch()` + `async/await` (no bloquea) |
| `register_shutdown_function` / `set_exception_handler` | `installGlobalErrorHandlers()` en `errorReporter.ts` |

---

## 8. Cómo leer cualquier archivo `.tsx` de Mostra en 30 segundos

Cuando abras una pantalla nueva (ej. `ProductosPage.tsx` o `PosPage.tsx`), síguelo siempre en este orden:

1. **Arriba (imports):** mira qué componentes de `design-system` usa, qué hooks (`useAuth`, `useLiveSync`, `useToast`) y qué archivo de `shared/api/*Api.ts` llama. Ahí ya sabes el 80% de qué hace la pantalla.
2. **Interfaces (`interface ...`):** es el "contrato de datos" (la forma exacta de los JSON y props).
3. **Arriba de la función del componente:** lee los `useState` (qué datos pueden cambiar en esta pantalla) y `useRef` (qué elementos DOM o referencias guarda).
4. **Los `useEffect`:** responden la pregunta *"¿qué dispara automáticamente esta pantalla al abrirse o cuando algo cambia?"*.
5. **Al final (`return (...)`):** el JSX que realmente se dibuja. No intentes leerlo todo de golpe; sigue cada `onClick={...}` o `onSubmit={...}` hacia arriba para ver qué función dispara.

---

## Referencias relacionadas en este repositorio

- [api_contract.md](./api_contract.md) — Contratos JSON entre `frontend/` y `backend/`.
- [db_schema.md](./db_schema.md) — Esquema MariaDB que alimenta los endpoints consumidos por `shared/api/*`.
- [DESIGN_V2.md](./DESIGN_V2.md) — Tokens visuales, paleta y reglas UI que implementa `frontend/src/design-system/`.
