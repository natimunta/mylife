# My Life: puesta en marcha (sin terminal)

## 1. Crear la base de datos
1. Entra en supabase.com, crea una cuenta gratuita y pulsa **New project**. Región: una europea.
2. Menú **SQL Editor**, pega todo `esquema.sql` y pulsa **Run**.

## 2. Crear tu usuario
1. **Authentication > Users > Add user > Create new user**. Pon tu correo y contraseña y marca **Auto Confirm User**.
2. En los ajustes de **Authentication**, desactiva **Allow new users to sign up**.

## 3. Conectar la app
En **Project Settings > API** (o **API Keys**) copia la **Project URL** y la clave **publishable** (o **anon**).
Pégalas en `config.js` con el Bloc de notas. Nunca pongas la clave **secret** ni **service_role**.

## 4. Publicarla (GitHub Pages)
1. Crea una cuenta en github.com. Pulsa **+ > New repository**, nombre `mylife`, **Public**.
2. Pulsa **uploading an existing file**, arrastra todos los archivos y pulsa **Commit changes**.
3. **Settings > Pages**: Source **Deploy from a branch**, rama **main**, **Save**. En unos minutos verás tu dirección.
4. En Supabase, **Authentication > URL Configuration > Site URL**: pega esa dirección.

El código será público, pero tus datos no: están protegidos por tu contraseña.

## 5. Instalarla
- iPhone / iPad: Safari > Compartir > Añadir a pantalla de inicio.
- Android: Chrome > menú ⋮ > Instalar aplicación.
- Windows / Mac: Chrome o Edge > icono de instalar en la barra de direcciones.

## Límites gratuitos (consultados el 1/1/2027)
Supabase Free: 500 MB de base de datos, 2 proyectos, y **se pausa tras una semana con poca actividad** (se reactiva desde su panel). Revisa supabase.com/pricing.

## Copias y actualizaciones
Ajustes > Exportar copia (JSON). Aún no hay importación.
Para actualizar, sube los archivos nuevos **sin sobrescribir tu config.js**. Los datos siguen en Supabase.

## Estado
- Programado, sin probar: acceso, recuperación de contraseña, sincronización, Mi día (intención, agua, pasos, tareas, prioridades), ajustes, modo oscuro, PWA, exportación JSON.
- Depende de configuración externa: Supabase y GitHub Pages.
- Pendiente de la fase 1: personalizar colores, ordenar tarjetas.
- Pendiente: fases 2 a 6 (académica y Pomodoro; hábitos, tareas completas y calendario; deporte; desarrollo personal; avanzadas).

## Limitaciones
- Sin conexión funciona con la sesión ya iniciada; si la sesión caduca estando sin internet, puede pedir que entres de nuevo.
- La copia local usa localStorage (más adelante, IndexedDB).
- Datos en una sola tabla flexible. Las tablas por área se añadirán con migraciones.
- Conflictos: gana el cambio más reciente según el reloj de cada dispositivo.

## Para seguir en otra conversación
Adjunta estos archivos y tu documento de requisitos, y pide la fase 2.
