# Creatina

Calendario estático para registrar la creatina, con sincronización entre dispositivos mediante Supabase y hosting en Netlify. Mantiene el diseño negro y dorado y permite marcar con un toque o marcar «No tomado» manteniendo presionado.

## Preparación de Supabase

1. Crea un proyecto en Supabase.
2. En **SQL Editor**, crea una consulta nueva, pega todo el contenido de `supabase.sql` y pulsa **Run**. Esto crea `public.creatine_days`, activa RLS, limita las filas al usuario autenticado y habilita los cambios en tiempo real.
3. En **Authentication → Providers → Email**, deja habilitado el acceso por enlace mágico.
4. Copia la **Project URL** y la clave **anon/public** (en algunos paneles aparece como **publishable key**). Pégalas en `supabase-config.js`, reemplazando `https://TU_PROYECTO.supabase.co` y `PEGA_AQUI_TU_ANON_PUBLIC_KEY`.
5. Nunca pegues en el frontend una clave `service_role`, `secret` o privada. La URL y la clave anon/public están diseñadas para estar en el navegador; RLS protege las filas.

La primera vez que una cuenta inicia sesión, los registros antiguos de `Creatinaaaa.calendar.v1` y `creatine.calendar.v1` disponibles en ese mismo sitio se copian a esa cuenta sin reemplazar días que ya estén en la nube. Los cambios sin conexión quedan en una cola local y se envían al recuperar internet.

**Importante si la versión vieja se abrió como archivo `file://`:** el navegador separa esos datos de la dirección nueva de Netlify. Antes de dejar de usar el archivo local, pulsa **Descargar copia local**; luego, en el sitio publicado e iniciada la sesión, pulsa **Importar copia local** y selecciona el JSON descargado. Así se transfieren también esos datos antiguos.

## Publicar en Netlify desde GitHub

1. Crea un repositorio **privado** en GitHub. No marques la opción para añadir README, licencia ni `.gitignore` (ya existen aquí).
2. Desde la terminal de VS Code, dentro de esta carpeta, ejecuta:

   ```text
   git remote add origin https://github.com/TU_USUARIO/TU_REPOSITORIO.git
   git branch -M main
   git push -u origin main
   ```

3. En Netlify, selecciona **Add new site → Import an existing project → GitHub** y elige ese repositorio. La configuración ya está en `netlify.toml`; Netlify publicará la carpeta raíz.
4. Cuando Netlify asigne una dirección (por ejemplo, `https://tu-sitio.netlify.app`), ve a Supabase **Authentication → URL Configuration**:
   - **Site URL**: la dirección exacta de Netlify.
   - **Redirect URLs**: añade esa dirección con `/**` al final, por ejemplo `https://tu-sitio.netlify.app/**`.
5. Guarda los cambios en Supabase. Si cambias `supabase-config.js`, haz commit y push para que Netlify publique la nueva configuración.

## Probar la sincronización

Abre el sitio de Netlify, escribe el mismo correo en la computadora y el celular y abre el enlace mágico que recibas. Marca un día en un dispositivo: el otro dispositivo abierto debe actualizarse automáticamente. Si no hay internet, la app avisa y guarda los cambios pendientes en ese dispositivo para reintentarlos al volver la conexión.

Para impedir que otras personas creen cuentas, usa tu correo y, después de iniciar sesión por primera vez, desactiva los registros de nuevos usuarios en **Authentication → Settings**. RLS seguirá separando las filas por usuario aunque hubiera otras cuentas.

## Agregar al inicio en el celular

Abre el sitio de Netlify en el navegador del celular y elige **Agregar a pantalla de inicio** (iPhone/Safari) o **Instalar aplicación / Agregar a pantalla de inicio** (Android/Chrome). La app usa el nombre Creatina y un ícono negro y dorado.
