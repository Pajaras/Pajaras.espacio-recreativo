const SUPABASE_URL = 'https://TU-PROYECTO.supabase.co';
const SUPABASE_ANON_KEY = 'TU-ANON-PUBLIC-KEY';

export const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// 1. Cargar datos iniciales (config, profes, talleres)
export async function fetchCatalogo() {
  const [cfgRes, profRes, talRes] = await Promise.all([
    sb.from('space_config').select('*').eq('id', 1).single(),
    sb.from('profes').select('*').order('orden', { ascending: true }),
    sb.from('talleres').select('*').order('created_at', { ascending: true })
  ]);

  if (cfgRes.error) throw cfgRes.error;
  if (profRes.error) throw profRes.error;
  if (talRes.error) throw talRes.error;

  return {
    config: {
      nombre: cfgRes.data.nombre,
      sub: cfgRes.data.sub,
      frase: cfgRes.data.frase,
      direccion: cfgRes.data.direccion,
      primary: cfgRes.data.primary_color,
      bg: cfgRes.data.bg_color,
      logoImg: cfgRes.data.logo_url
    },
    profes: profRes.data.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      rol: p.rol,
      img: p.img_url
    })),
    talleres: talRes.data.map((t) => ({
      id: t.id,
      sector: t.sector,
      cat: t.cats || [],
      titulo: t.titulo,
      profe: t.profe,
      cupo: t.cupo,
      precio: t.precio,
      img: t.img_url,
      activo: t.activo
    }))
  };
}

// 2. Reserva atómica con descuento de cupo en servidor
export async function crearReservaRemota({ tallerId, alumnoNombre, contacto }) {
  const { data, error } = await sb.rpc('crear_reserva', {
    p_taller_id: tallerId,
    p_alumno_nombre: alumnoNombre,
    p_contacto: contacto
  });
  if (error) throw error;
  return data?.[0]; // { code, estado, cupo_restante }
}

// 3. Login, sesión y verificación de rol admin
export async function loginAdmin(email, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return checkIsAdmin(data.user.id);
}

export async function logoutAdmin() {
  await sb.auth.signOut();
}

export async function checkIsAdmin(userId) {
  if (!userId) return false;
  const { data, error } = await sb
    .from('admin_users')
    .select('user_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) return false;
  return Boolean(data);
}

export async function getCurrentAdminSession() {
  const { data, error } = await sb.auth.getSession();
  if (error || !data?.session?.user) return { user: null, isAdmin: false };
  const isAdmin = await checkIsAdmin(data.session.user.id);
  return { user: data.session.user, isAdmin };
}

// 4. Guardar configuración del espacio (solo si el usuario es admin)
export async function guardarConfigRemota(cfg) {
  const { error } = await sb
    .from('space_config')
    .update({
      nombre: cfg.nombre,
      sub: cfg.sub,
      frase: cfg.frase,
      direccion: cfg.direccion,
      primary_color: cfg.primary,
      bg_color: cfg.bg,
      logo_url: cfg.logoImg,
      updated_at: new Date().toISOString()
    })
    .eq('id', 1);
  if (error) throw error;
}

// 5. CRUD de talleres (requiere sesión admin)
export async function upsertTaller(taller) {
  const payload = {
    id: taller.id,
    sector: taller.sector,
    cats: taller.cat,
    titulo: taller.titulo.trim(),
    profe: taller.profe.trim(),
    cupo: Math.max(0, Number(taller.cupo) || 0),
    precio: taller.precio.trim(),
    img_url: taller.img.trim(),
    activo: taller.activo ?? true
  };
  const { data, error } = await sb
    .from('talleres')
    .upsert(payload, { onConflict: 'id' })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function archivarTaller(id, activo = false) {
  const { error } = await sb
    .from('talleres')
    .update({ activo })
    .eq('id', id);
  if (error) throw error;
}

export async function eliminarTallerDefinitivo(id) {
  const { error } = await sb
    .from('talleres')
    .delete()
    .eq('id', id);
  if (error) throw error;
}

// 6. Reservas para coordinadoras
export async function fetchReservasAdmin(estado = 'todas') {
  let query = sb
    .from('reservas')
    .select('id, code, taller_id, alumno_nombre, contacto, estado, created_at, talleres(titulo)')
    .order('created_at', { ascending: false });

  if (estado !== 'todas') {
    query = query.eq('estado', estado);
  }

  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

export async function actualizarEstadoReserva(reservaId, nuevoEstado) {