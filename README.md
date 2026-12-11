# ARK Work

Versión web de la integración con ARK Gestión Veterinaria para **ChatGPT Work**. Servidor MCP remoto por HTTPS, OAuth con PKCE y skills de clínica, almacén y compras. No requiere Node.js en el ordenador de cada usuario.

**El paquete y el servidor están en la versión 0.3.1.** Comprueba la versión que ejecuta tu VPS en `/healthz`. La actualización de GitHub requiere un despliegue en el servidor antes de aparecer en las herramientas de ChatGPT.

## Qué hace

- Reutiliza las 39 herramientas del plugin local [ark-vet](https://github.com/GermanQuintana/ark-vet), con contexto de clínica aislado por conexión. Añade `get_profile` para identificar el perfil autenticado.
- Cada usuario se conecta con el código de empresa, usuario y contraseña de su ARK en una pantalla HTTPS del servicio; no los escribe en el chat.
- Permite consentir solo lectura (43 herramientas contando perfil) o lectura y escritura (52 herramientas; 56 con el nuevo permiso experimental de catálogo habilitado). Compras, pedidos y comunicaciones mantienen vista previa y confirmación expresa; el permiso OAuth no sustituye la confirmación de cada operación.
- Guarda credenciales y registros OAuth cifrados con AES-256-GCM en SQLite; los tokens opacos se buscan por hash. No almacena historias clínicas ni documentos consultados en su base de datos. Los resultados solicitados viajan a ChatGPT.
- Usa sesiones MCP sin estado: cada petición crea un cliente ARK exclusivo para el perfil autenticado. Ninguna herramienta acepta un tenant o contraseña para cambiar de conexión.

## Cómo lo utilizará un compañero cuando esté publicado

1. Instalar **ARK Work** desde el enlace del plugin o el catálogo compartido disponible para su cuenta.
2. Pulsar **Conectar** y completar la autorización HTTPS con su acceso a ARK. Puede autorizar solo consultas o marcar el permiso para compras, pedidos y comunicaciones.
3. Abrir un chat de Work, mencionar el plugin y pedir «Consulta mi empresa y los centros disponibles».
4. Pedir consultas o adjuntar un albarán y solicitar «Usa la skill de compras y prepara este albarán para el centro [nombre]». La vista previa debe mostrar la cantidad y el precio en la unidad de compra del proveedor. ARK convierte a unidades de venta internamente.

Instalar el repositorio desde una conversación web no despliega el servidor. El registro del MCP y la distribución del plugin dependen de los controles disponibles en la cuenta o workspace de ChatGPT.

## Despliegue del mantenedor

Hace falta un servidor con Docker, almacenamiento persistente, un dominio con DNS dirigido a él y salida HTTPS hacia la API de ARK. Esta versión está pensada para **una instancia del servicio con volumen persistente**, no para funciones sin disco o varias réplicas. El coste del alojamiento depende del proveedor.

1. Clona el repositorio en el servidor. Copia `.env.example` a `.env` y configura `WORK_DOMAIN`.
2. Genera una clave de 32 bytes: `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Guarda el resultado como `WORK_ENCRYPTION_KEY` en el gestor de secretos o `.env` del servidor. Conserva una copia segura separada: sin ella no podrás descifrar los perfiles. No la pegues en chats ni la subas a GitHub.
3. Configura `OAUTH_REDIRECT_URIS` con la **URI exacta mostrada en la pantalla de gestión del MCP en ChatGPT**. Si hay varias, sepáralas por comas. No se permiten comodines. La URI estable solo debe usarse si ChatGPT muestra esa para tu conexión.
4. Revisa `ARK_BASE_URL`. Es una dirección del administrador, no una URL arbitraria suministrada por cada usuario. Para otra instalación de ARK con distinta API, configura otra instancia del servicio.
5. Ejecuta `docker compose up -d --build`. Caddy gestiona HTTPS; los puertos públicos son 80 y 443. El backend no publica su puerto directamente. Comprueba `https://TU_DOMINIO/healthz` y los metadatos OAuth.

No hay acceso de una clínica preconfigurado. No uses ni copies el `.env` del plugin local: en este servicio las conexiones de usuarios se crean por OAuth.

## Registro y paquete del plugin para Work web

1. En ChatGPT, abre **Plugins > + > Add custom MCP server**. Introduce `https://TU_DOMINIO/mcp` y configura OAuth con los scopes `ark:read ark:write` si quieres ofrecer ambas modalidades. El usuario aún debe consentir las escrituras. El servidor ofrece registro dinámico de clientes (DCR) y admite `none` o `client_secret_post`; no `client_secret_basic`. Copia del panel la URI de retorno exacta y añádela a la configuración del servidor antes de autorizar.
2. Crea y prueba la conexión. Su identificador técnico comienza por `plugin_asdk_app...` y aparece en la gestión del plugin.
3. Ejecuta en este repositorio:

```sh
node scripts/configure-plugin.mjs --url https://TU_DOMINIO --app-id plugin_asdk_app_ID_REAL
```

El script genera `plugin/plugin.json`, `.app.json` con la conexión registrada, `mcp.json` remoto y `.agents/plugins/marketplace.json`. Los archivos generados contienen identificadores públicos de conexión, nunca contraseñas. Revisa los valores y publícalos junto a las skills.

4. Vincula o importa el paquete con las opciones de plugins de tu cuenta. En Work también puedes proporcionar el ID técnico a `@plugin-creator` para asociar el MCP y las skills. Para compartirlo ampliamente, usa el flujo de publicación de plugins de OpenAI; no confundas tener un repositorio público con estar publicado en su directorio.
5. Prueba instalación y autorización desde una segunda cuenta antes de invitar a compañeros. Comprueba que ve su empresa y que una compra solo se guarda tras mostrar la vista previa y recibir confirmación. No uses una escritura real como primera prueba.

Documentación oficial: [inicio rápido](https://developers.openai.com/plugins/quickstart), [autenticación](https://developers.openai.com/plugins/build/auth) y [empaquetado](https://developers.openai.com/plugins/build/plugins).

## Catálogo 0.3.1

Cuatro nuevas herramientas de consulta y cálculo están disponibles sin permisos de escritura adicionales. Las cuatro nuevas escrituras de catálogo siguen desactivadas por defecto: `WORK_ENABLE_CATALOG_WRITES=false`. Mantén ese valor hasta validar alta y edición en un entorno autorizado. Además, `WORK_CATALOG_ALLOWED_TENANTS` debe contener los códigos exactos de empresa autorizados, separados por comas. Una lista vacía deniega todas las escrituras de catálogo, incluso con el permiso global habilitado. Nunca incluyas códigos reales en GitHub. El control utiliza el perfil OAuth autenticado, no un argumento de la herramienta. El consentimiento OAuth `ark:write` sigue siendo obligatorio. El alta se limita a productos y servicios simples y la edición a descripciones, último coste y PVP finales. Consulta [alcance y validación](docs/CATALOGO-TARIFAS-FASE-1.md).

## Desarrollo y pruebas

Node.js 24 o posterior en el servidor/desarrollo:

```sh
npm ci
npm test
npm audit
```

Las pruebas usan un ARK falso local y comprueban aislamiento entre clínicas, PKCE, audiencia, códigos de un solo uso, CSRF, permisos de escritura, perfiles estables, cifrado en disco, rotación y revocación de tokens. No usan datos de producción.

## Operación y límites

- Conserva y protege el volumen SQLite y la clave de cifrado. Las actualizaciones de código no deben borrar ese volumen ni generar otra clave.
- Revocar la conexión invalida sus tokens. El perfil cifrado permanece en el almacenamiento; la eliminación de perfiles y las políticas de retención requieren un procedimiento del operador antes de un lanzamiento general. No hay panel administrativo de borrado en esta versión.
- El endpoint de salud no verifica disponibilidad ni credenciales de una clínica.
- No actives registro de cuerpos, contraseñas, cookies o tokens en el proxy ni en el alojamiento. El servicio no imprime esos datos.
- Las pruebas automatizadas no sustituyen validar OAuth con una cuenta real de ChatGPT, revisar el despliegue y realizar una revisión de seguridad antes de ofrecer un servicio multiclínica público.
- El mismo perfil se identifica por la combinación de URL de ARK, código de empresa y usuario. Si el proveedor cambia esos identificadores, se considerará otro perfil.

## Tarifas de proveedores y edición de productos

La skill **Precios proveedores** (`$precios-proveedores`) revisa PDF, imágenes y Excel, cruza artículos y existencias y prepara cambios de coste, PVP y nombre interno. Mantiene el margen histórico fiable de tarifa 1; la tarifa 2 de personal queda a coste, con redondeo hacia arriba y margen objetivo del 0–2 %. Un PVP explícito del usuario se respeta y se informa del margen resultante. Al cambiar precios, añade o sustituye el año de revisión del nombre interno; conserva la descripción externa.

**Flujo:** revisar → mostrar tabla anterior/propuesto → esperar confirmación explícita → aplicar solo lo aprobado → verificar lo guardado. Una confirmación cubre la tanda presentada; los cambios materiales requieren nueva revisión de lo afectado. No se rellenan ni guardan campos antes de confirmar.

El MCP actual no incorpora edición de artículos existentes. Si hay navegador accesible con ARK en el mismo centro y permisos adecuados, la skill puede aplicar allí los cambios tras confirmarlos y contrastar el resultado con el MCP. Si no hay vía de edición, entrega la propuesta pendiente sin afirmar que está aplicada. No se crean compras ni entradas de stock para simular una edición de precios. No se incluyen datos reales ni credenciales en esta mejora.

ARK Work sigue requiriendo despliegue y registro del servicio remoto. La skill no proporciona control del equipo a una sesión web que carezca de esa capacidad. El paquete de skills se distribuye junto al servidor con la misma versión.

## Facturas de proveedor e historiales

El circuito completo de conciliación de albaranes, anotación de condiciones, vencimientos, pagos y edición de visitas existentes se describe en [FACTURAS-PROVEEDORES-Y-ESCRITURA.md](docs/FACTURAS-PROVEEDORES-Y-ESCRITURA.md). Requiere desplegar esta versión y autorizar escritura; disponer de una skill no activa el servidor.


## Flujos de catálogo, ventas y facturación

- [Alta de productos](plugin/skills/ark-crear-productos/SKILL.md): EAN, unidades de compra y venta, controles de almacén y cálculo de PVP.
- [Albaranes de venta](plugin/skills/ark-albaranes-venta/SKILL.md): revisión en la terminal de ARK y guardado tras confirmación.
- [Conciliación de facturas](plugin/skills/ark-conciliar-facturas/SKILL.md): verifica albaranes vinculados, forma de pago, vencimientos y cobros o pagos existentes.

El alta general de catálogo, el guardado de albaranes de venta y el registro de cobros de clientes usan la interfaz de ARK si la conexión no expone esas escrituras. La revisión de facturas de proveedor reutiliza las herramientas MCP documentadas en [Facturas de proveedor y escritura clínica](docs/FACTURAS-PROVEEDORES-Y-ESCRITURA.md).

## Compatibilidad de la API

Consulta el [registro técnico de compatibilidad y mantenimiento](docs/API-COMPATIBILITY.md).
