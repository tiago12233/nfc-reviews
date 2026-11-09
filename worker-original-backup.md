export default {

&#x20; async fetch(request, env) {

&#x20;   const url = new URL(request.url);



*// =========================*

*// HELPERS*

*// =========================*



&#x20;   const escapeHtml = (value) =>

&#x20;     String(value ?? "")

&#x20;       .replace(/&/g, "&amp;")

&#x20;       .replace(/\</g, "&lt;")

&#x20;       .replace(/>/g, "&gt;")

&#x20;       .replace(/"/g, "&quot;")

&#x20;       .replace(/'/g, "&#039;");



*// =========================*

*// HOME*

*// =========================*



&#x20;   if (url.pathname === "/") {

&#x20;     return new Response("NFC Reviews is running!");

&#x20;   }



*// =========================*

*// TEST DATABASE*

*// =========================*



&#x20;   if (url.pathname === "/test") {

&#x20;     const result = await env["database-binding"]

&#x20;       .prepare("SELECT \* FROM cards ORDER BY code")

&#x20;       .all();



&#x20;     return Response.json(result);

&#x20;   }



*// =========================*

*// NFC PAGE*

*// =========================*



&#x20;   if (url.pathname.startsWith("/r/")) {

&#x20;     const code = url.pathname.split("/")[2];



&#x20;     if (!code) {

&#x20;       return new Response("Código NFC no encontrado", {

&#x20;         status: 400,

&#x20;       });

&#x20;     }



&#x20;     const card = await env["database-binding"]

&#x20;       .prepare("SELECT \* FROM cards WHERE code = ?")

&#x20;       .bind(code)

&#x20;       .first();



&#x20;     if (!card) {

&#x20;       return new Response("NFC no registrado", {

&#x20;         status: 404,

&#x20;       });

&#x20;     }



&#x20;     if (card.active !== 1) {

&#x20;       return new Response(

&#x20;         "Este servicio está temporalmente inactivo.",

&#x20;         { status: 403 }

&#x20;       );

&#x20;     }



*// Registrar escaneo*

&#x20;     await env["database-binding"]

&#x20;       .prepare(

&#x20;         "INSERT INTO scans (card_id, scanned_at) VALUES (?, ?)"

&#x20;       )

&#x20;       .bind(card.id, new Date().toISOString())

&#x20;       .run();



*// Datos personalizados*

&#x20;     const business = escapeHtml(

&#x20;       card.business || "Tu negocio"

&#x20;     );



&#x20;     const pageTitle = escapeHtml(

&#x20;       card.page_title || "¿Nos dejas una reseña?"

&#x20;     );



&#x20;     const pageMessage = escapeHtml(

&#x20;       card.page_message ||

&#x20;         "¿Disfrutaste tu experiencia? Déjanos una reseña en Google."

&#x20;     );



&#x20;     const googleUrl = escapeHtml(

&#x20;       card.google_url || "#"

&#x20;     );



&#x20;     const logoUrl = card.logo_url

&#x20;       ? escapeHtml(card.logo_url)

&#x20;       : "";



&#x20;     const firstLetter = escapeHtml(

&#x20;       String(card.business || "N")

&#x20;         .charAt(0)

&#x20;         .toUpperCase()

&#x20;     );



&#x20;     const logoHtml = logoUrl

&#x20;       ? \`

&#x20;         \<img

&#x20;           class="logo"

&#x20;           src="${logoUrl}"

&#x20;           alt="${business}"

&#x20;         \>

&#x20;       \`

&#x20;       : \`

&#x20;         \<div class="logo-placeholder">

&#x20;           ${firstLetter}

&#x20;         \</div>

&#x20;       \`;



*// Página NFC*

&#x20;     return new Response(

&#x20;       \`

\<!DOCTYPE html>



\<html lang="es">



\<head>



&#x20; \<meta charset="UTF-8">



&#x20; \<meta

&#x20;   name="viewport"

&#x20;   content="width=device-width, initial-scale=1"

&#x20; \>



&#x20; \<meta

&#x20;   name="theme-color"

&#x20;   content="#111111"

&#x20; \>



&#x20; \<meta

&#x20;   name="apple-mobile-web-app-title"

&#x20;   content="${business}"

&#x20; \>



&#x20; \<title>${pageTitle}\</title>



&#x20; ${

&#x20;   logoUrl

&#x20;     ? \`

&#x20;       \<link rel="icon" href="${logoUrl}">

&#x20;       \<link

&#x20;         rel="apple-touch-icon"

&#x20;         href="${logoUrl}"

&#x20;       \>

&#x20;     \`

&#x20;     : ""

&#x20; }



&#x20; \<style>



&#x20;   \* {

&#x20;     box-sizing: border-box;

&#x20;   }



&#x20;   body {



&#x20;     margin: 0;



&#x20;     min-height: 100vh;



&#x20;     display: flex;



&#x20;     align-items: center;



&#x20;     justify-content: center;



&#x20;     padding: 24px;



&#x20;     background: #f5f5f5;



&#x20;     color: #111;



&#x20;     font-family:

&#x20;       -apple-system,

&#x20;       BlinkMacSystemFont,

&#x20;       "Segoe UI",

&#x20;       Arial,

&#x20;       sans-serif;



&#x20;   }



&#x20;   .card {



&#x20;     width: 100%;



&#x20;     max-width: 430px;



&#x20;     background: white;



&#x20;     border-radius: 24px;



&#x20;     padding: 36px 24px;



&#x20;     text-align: center;



&#x20;     box-shadow:

&#x20;       0 10px 35px

&#x20;       rgba(0, 0, 0, .08);



&#x20;   }



&#x20;   .logo {



&#x20;     width: 96px;



&#x20;     height: 96px;



&#x20;     object-fit: contain;



&#x20;     border-radius: 20px;



&#x20;     margin-bottom: 20px;



&#x20;   }



&#x20;   .logo-placeholder {



&#x20;     width: 96px;



&#x20;     height: 96px;



&#x20;     margin:

&#x20;       0 auto 20px;



&#x20;     border-radius: 20px;



&#x20;     background: #111;



&#x20;     color: white;



&#x20;     display: flex;



&#x20;     align-items: center;



&#x20;     justify-content: center;



&#x20;     font-size: 32px;



&#x20;     font-weight: 700;



&#x20;   }



&#x20;   h1 {



&#x20;     margin:

&#x20;       0 0 10px;



&#x20;     font-size: 28px;



&#x20;   }



&#x20;   p {



&#x20;     margin:

&#x20;       0 auto 26px;



&#x20;     color: #666;



&#x20;     line-height: 1.5;



&#x20;     font-size: 16px;



&#x20;     max-width: 330px;



&#x20;   }



&#x20;   .stars {



&#x20;     font-size: 26px;



&#x20;     letter-spacing: 3px;



&#x20;     margin-bottom: 22px;



&#x20;   }



&#x20;   .button {



&#x20;     display: block;



&#x20;     width: 100%;



&#x20;     padding: 16px 20px;



&#x20;     border-radius: 14px;



&#x20;     background: #111;



&#x20;     color: white;



&#x20;     text-decoration: none;



&#x20;     font-weight: 700;



&#x20;     font-size: 16px;



&#x20;   }



&#x20;   .business {



&#x20;     margin-top: 20px;



&#x20;     color: #999;



&#x20;     font-size: 13px;



&#x20;   }



&#x20; \</style>



\</head>



\<body>



&#x20; \<main class="card">



&#x20;   ${logoHtml}



&#x20;   \<h1>${pageTitle}\</h1>



&#x20;   \<p>${pageMessage}\</p>



&#x20;   \<div class="stars">

&#x20;     ★★★★★

&#x20;   \</div>



&#x20;   \<a

&#x20;     class="button"

&#x20;     href="${googleUrl}"

&#x20;     target="\_blank"

&#x20;     rel="noopener"

&#x20;   \>

&#x20;     ⭐ Escribir reseña en Google

&#x20;   \</a>



&#x20;   \<div class="business">

&#x20;     ${business}

&#x20;   \</div>



&#x20; \</main>



\</body>



\</html>

&#x20;       \`,

&#x20;       {

&#x20;         headers: {

&#x20;           "Content-Type":

&#x20;             "text/html; charset=UTF-8",



&#x20;           "Cache-Control":

&#x20;             "no-store",

&#x20;         },

&#x20;       }

&#x20;     );

&#x20;   }



*// =========================*

*// ADMIN*

*// =========================*



&#x20;   if (url.pathname === "/admin") {



&#x20;     const password =

&#x20;       url.searchParams.get("password");



*// LOGIN*

&#x20;     if (password !== env.adminp) {



&#x20;       return new Response(

&#x20;         \`

\<!DOCTYPE html>



\<html lang="es">



\<head>



\<meta charset="UTF-8">



\<meta

&#x20; name="viewport"

&#x20; content="width=device-width, initial-scale=1"

\>



\<title>NFC Reviews — Admin\</title>



\</head>



\<body

style="

font-family:Arial,sans-serif;

max-width:450px;

margin:80px auto;

padding:20px;

"

\>



\<h1>NFC Reviews\</h1>



\<p>Panel de administración\</p>



\<form>



\<input

&#x20; type="password"

&#x20; name="password"

&#x20; placeholder="Contraseña"

&#x20; style="

&#x20;   padding:12px;

&#x20;   width:100%;

&#x20;   box-sizing:border-box;

&#x20;   margin:10px 0;

&#x20; "

\>



\<button

&#x20; type="submit"

&#x20; style="

&#x20;   padding:12px 20px;

&#x20;   cursor:pointer;

&#x20; "

\>

&#x20; Entrar

\</button>



\</form>



\</body>



\</html>

&#x20;         \`,

&#x20;         {

&#x20;           headers: {

&#x20;             "Content-Type":

&#x20;               "text/html; charset=UTF-8",

&#x20;           },

&#x20;         }

&#x20;       );

&#x20;     }



*// GET CARDS*



&#x20;     const result =

&#x20;       await env["database-binding"]

&#x20;         .prepare(\`

&#x20;           SELECT

&#x20;             c.id,

&#x20;             c.code,

&#x20;             c.business,

&#x20;             c.google_url,

&#x20;             c.logo_url,

&#x20;             c.page_title,

&#x20;             c.page_message,

&#x20;             c.active,

&#x20;             COUNT(s.id) AS scans,

&#x20;             MAX(s.scanned_at) AS last_scan



&#x20;           FROM cards c



&#x20;           LEFT JOIN scans s

&#x20;             ON s.card_id = c.id



&#x20;           GROUP BY c.id



&#x20;           ORDER BY c.code

&#x20;         \`)

&#x20;         .all();



&#x20;     const cards = result.results;



&#x20;     const rows = cards.map((card) => {



&#x20;       const nfcLink =

&#x20;         \`${url.origin}/r/${card.code}\`;



&#x20;       const lastScan =

&#x20;         card.last_scan

&#x20;           ? new Date(

&#x20;               card.last_scan

&#x20;             ).toLocaleString("es-PE", {

&#x20;               timeZone:

&#x20;                 "America/Lima",

&#x20;               dateStyle:

&#x20;                 "short",

&#x20;               timeStyle:

&#x20;                 "short",

&#x20;             })

&#x20;           : "Nunca";



&#x20;       return \`

\<tr>



\<td>

\<strong>

${escapeHtml(card.code)}

\</strong>

\</td>



\<td>

${escapeHtml(card.business)}

\</td>



\<td>

${escapeHtml(

&#x20; card.page_title ||

&#x20; card.business ||

&#x20; "—"

)}

\</td>



\<td>

${

&#x20; card.active === 1

&#x20;   ? '\<span class="active">● Activa\</span>'

&#x20;   : '\<span class="inactive">● Inactiva\</span>'

}

\</td>



\<td>

${card.scans}

\</td>



\<td>

${lastScan}

\</td>



\<td>



\<div class="actions">



\<a

&#x20; href="${nfcLink}"

&#x20; target="\_blank"

&#x20; class="button"

\>

Ver NFC

\</a>



\<a

&#x20; href="${escapeHtml(card.google_url)}"

&#x20; target="\_blank"

&#x20; class="button secondary"

\>

Google

\</a>



\<button

&#x20; class="button secondary"

&#x20; onclick="copyLink('${nfcLink}')"

\>

Copiar link

\</button>



\<a

&#x20; href="/admin/edit/${encodeURIComponent(card.code)}?password=${encodeURIComponent(password)}"

&#x20; class="button secondary"

\>

Editar

\</a>



\</div>



\</td>



\</tr>

&#x20;       \`;

&#x20;     }).join("");



&#x20;     return new Response(

&#x20;       \`

\<!DOCTYPE html>



\<html lang="es">



\<head>



\<meta charset="UTF-8">



\<meta

name="viewport"

content="width=device-width, initial-scale=1"

\>



\<title>NFC Reviews — Admin\</title>



\<style>



\* {

box-sizing:border-box;

}



body {



font-family:Arial,sans-serif;



margin:0;



background:#f5f5f5;



color:#111;



}



.container {



max-width:1400px;



margin:auto;



padding:30px;



}



h1 {



margin-bottom:5px;



}



.subtitle {



color:#666;



margin-bottom:30px;



}



.table-container {



background:white;



border-radius:10px;



overflow-x:auto;



box-shadow:

0 2px 10px

rgba(0,0,0,.05);



}



table {



width:100%;



border-collapse:collapse;



min-width:1000px;



}



th {



background:#111;



color:white;



padding:14px;



text-align:left;



}



td {



padding:14px;



border-bottom:

1px solid #eee;



vertical-align:middle;



}



tr:last-child td {



border-bottom:none;



}



.active {



color:#16803c;



font-weight:bold;



}



.inactive {



color:#777;



}



.actions {



display:flex;



gap:6px;



flex-wrap:wrap;



}



.button {



display:inline-block;



padding:8px 11px;



border-radius:6px;



background:#111;



color:white;



text-decoration:none;



border:none;



cursor:pointer;



font-size:13px;



}



.button.secondary {



background:#eee;



color:#111;



}



.button:hover {



opacity:.8;



}



@media(max-width:700px) {



.container {



padding:15px;



}



}



\</style>



\</head>



\<body>



\<div class="container">



\<h1>NFC Reviews\</h1>



\<div class="subtitle">

Panel de administración

\</div>



\<div class="table-container">



\<table>



\<thead>



\<tr>



\<th>Código\</th>



\<th>Negocio\</th>



\<th>Página\</th>



\<th>Estado\</th>



\<th>Escaneos\</th>



\<th>Último escaneo\</th>



\<th>Acciones\</th>



\</tr>



\</thead>



\<tbody>



${rows}



\</tbody>



\</table>



\</div>



\</div>



\<script>



function copyLink(link) {



navigator.clipboard

.writeText(link);



alert("Link NFC copiado");



}



\</script>



\</body>



\</html>

&#x20;       \`,

&#x20;       {

&#x20;         headers: {

&#x20;           "Content-Type":

&#x20;             "text/html; charset=UTF-8",

&#x20;         },

&#x20;       }

&#x20;     );

&#x20;   }



*// =========================*

*// EDIT CARD*

*// =========================*



&#x20;   if (

&#x20;     url.pathname.startsWith(

&#x20;       "/admin/edit/"

&#x20;     )

&#x20;   ) {



&#x20;     const code =

&#x20;       url.pathname.split("/")[3];



&#x20;     const password =

&#x20;       url.searchParams.get(

&#x20;         "password"

&#x20;       );



&#x20;     if (password !== env.adminp) {



&#x20;       return new Response(

&#x20;         "No autorizado",

&#x20;         {

&#x20;           status:401,

&#x20;         }

&#x20;       );



&#x20;     }



&#x20;     const card =

&#x20;       await env["database-binding"]

&#x20;         .prepare(

&#x20;           "SELECT \* FROM cards WHERE code = ?"

&#x20;         )

&#x20;         .bind(code)

&#x20;         .first();



&#x20;     if (!card) {



&#x20;       return new Response(

&#x20;         "Tarjeta no encontrada",

&#x20;         {

&#x20;           status:404,

&#x20;         }

&#x20;       );



&#x20;     }



&#x20;     return new Response(

&#x20;       \`

\<!DOCTYPE html>



\<html lang="es">



\<head>



\<meta charset="UTF-8">



\<meta

name="viewport"

content="width=device-width, initial-scale=1"

\>



\<title>

Editar ${escapeHtml(card.code)}

\</title>



\</head>



\<body

style="

font-family:Arial,sans-serif;

max-width:600px;

margin:50px auto;

padding:20px;

"

\>



\<h1>

Editar NFC

${escapeHtml(card.code)}

\</h1>



\<form

method="POST"

action="/admin/update/${encodeURIComponent(card.code)}?password=${encodeURIComponent(password)}"

\>



\<label>

Negocio

\</label>



\<input

name="business"

value="${escapeHtml(card.business)}"

style="

width:100%;

padding:12px;

margin:8px 0 20px;

"

required

\>



\<label>

Google Review URL

\</label>



\<input

name="google_url"

value="${escapeHtml(card.google_url)}"

style="

width:100%;

padding:12px;

margin:8px 0 20px;

"

required

\>



\<label>

Título de la página

\</label>



\<input

name="page_title"

value="${escapeHtml(

&#x20; card.page_title ||

&#x20; "¿Nos dejas una reseña?"

)}"

style="

width:100%;

padding:12px;

margin:8px 0 20px;

"

required

\>



\<label>

Mensaje

\</label>



\<textarea

name="page_message"

style="

width:100%;

min-height:100px;

padding:12px;

margin:8px 0 20px;

font-family:Arial,sans-serif;

"

\>${escapeHtml(

&#x20; card.page_message ||

&#x20; "¿Disfrutaste tu experiencia? Déjanos una reseña en Google."

)}\</textarea>



\<label>

URL del logo

\</label>



\<input

name="logo_url"

value="${escapeHtml(

&#x20; card.logo_url || ""

)}"

placeholder="https\://ejemplo.com/logo.png"

style="

width:100%;

padding:12px;

margin:8px 0 20px;

"

\>



\<small

style="

display:block;

color:#666;

margin-top:-12px;

margin-bottom:20px;

"

\>

Usa una URL pública directa a una imagen

(PNG, JPG o WebP).

\</small>



\<label>



\<input

type="checkbox"

name="active"

${card.active === 1

&#x20; ? "checked"

&#x20; : ""}

\>



Servicio activo



\</label>



\<br>\<br>



\<button

type="submit"

style="

padding:12px 20px;

cursor:pointer;

"

\>

Guardar cambios

\</button>



\</form>



\<br>



\<a

href="/admin?password=${encodeURIComponent(password)}"

\>

← Volver al panel

\</a>



\</body>



\</html>

&#x20;       \`,

&#x20;       {

&#x20;         headers: {

&#x20;           "Content-Type":

&#x20;             "text/html; charset=UTF-8",

&#x20;         },

&#x20;       }

&#x20;     );

&#x20;   }



*// =========================*

*// UPDATE CARD*

*// =========================*



&#x20;   if (

&#x20;     request.method === "POST" &&

&#x20;     url.pathname.startsWith(

&#x20;       "/admin/update/"

&#x20;     )

&#x20;   ) {



&#x20;     const code =

&#x20;       url.pathname.split("/")[3];



&#x20;     const password =

&#x20;       url.searchParams.get(

&#x20;         "password"

&#x20;       );



&#x20;     if (password !== env.adminp) {



&#x20;       return new Response(

&#x20;         "No autorizado",

&#x20;         {

&#x20;           status:401,

&#x20;         }

&#x20;       );



&#x20;     }



&#x20;     const form =

&#x20;       await request.formData();



&#x20;     const business =

&#x20;       form.get("business");



&#x20;     const google_url =

&#x20;       form.get("google_url");



&#x20;     const page_title =

&#x20;       form.get("page_title");



&#x20;     const page_message =

&#x20;       form.get("page_message");



&#x20;     const logo_url =

&#x20;       form.get("logo_url");



&#x20;     const active =

&#x20;       form.get("active")

&#x20;         ? 1

&#x20;         : 0;



&#x20;     await env["database-binding"]

&#x20;       .prepare(\`

&#x20;         UPDATE cards



&#x20;         SET

&#x20;           business = ?,

&#x20;           google_url = ?,

&#x20;           page_title = ?,

&#x20;           page_message = ?,

&#x20;           logo_url = ?,

&#x20;           active = ?



&#x20;         WHERE code = ?

&#x20;       \`)

&#x20;       .bind(

&#x20;         business,

&#x20;         google_url,

&#x20;         page_title,

&#x20;         page_message,

&#x20;         logo_url,

&#x20;         active,

&#x20;         code

&#x20;       )

&#x20;       .run();



&#x20;     return Response.redirect(

&#x20;       \`${url.origin}/admin?password=${encodeURIComponent(password)}\`,

&#x20;       302

&#x20;     );

&#x20;   }



*// =========================*

*// 404*

*// =========================*



&#x20;   return new Response(

&#x20;     "Ruta no encontrada",

&#x20;     {

&#x20;       status:404,

&#x20;     }

&#x20;   );

&#x20; },

};