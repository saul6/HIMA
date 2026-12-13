// M82 · Recepción diaria de fruta por ítem: catálogo por organización, entregas y líneas.
// El bloque de la hoja y ORG/CONV los resuelve la BD desde el código del ítem (trigger); el front nunca los manda.
import { useState, useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuthContext } from '@/context/AuthContext'

const tbl = (name: string) => (supabase as any).from(name)
const rpc = (fn: string, args: Record<string, unknown>) => (supabase as any).rpc(fn, args)

export type M82Estado = 'PRECAPTURA' | 'ACEPTADA' | 'RECHAZADA' | 'RETENIDA'

export interface M82Bloque {
  id: string
  clave: string
  titulo: string
  pagina: number
  posicion: 'completa' | 'izquierda' | 'derecha'
  max_columnas: number
  max_renglones: number
  orden: number
  fruta?: string | null
}

export interface M82Item {
  id: string
  bloque_id: string
  codigo: string
  presentacion: string
  clasificacion: 'ORG' | 'CONV'
  orden: number
  /** Dado de alta al capturar: falta presentación y bloque (lo completa el encargado o el administrador). */
  pendiente_completar?: boolean
}

export interface M82Linea {
  id: string
  entrega_id: string
  codigo: string
  bloque_clave: string | null
  clasificacion: 'ORG' | 'CONV' | null
  cajas_declaradas: number
  cajas_confirmadas: number | null
  /** Cajas rechazadas de este ítem (suma de sus papeletas de ingreso RECHAZADA en M84). */
  cajas_rechazadas: number
  /** Cajas de un rechazo de recepción (parcial o total) que siguen RETENIDA en M84: falta validar o decidir. */
  cajas_por_decidir: number
  orden: number
}

export interface M82Entrega {
  id: string
  org_id: string
  rancho_id: string
  fecha: string
  hora: string
  empresa: string
  codigo_productor: string
  estado: M82Estado
  pase_anden: boolean
  limp_be: boolean | null
  limp_l: boolean | null
  limp_lp: boolean | null
  observaciones: string | null
  creado_por: string | null
  confirmado_en: string | null
  rancho_nombre: string
  lineas: M82Linea[]
}

/** Relación productor → ítem → clase observada en el historial de recepción. Es solo sugerencia: no restringe ni llena la captura. */
export interface M82Sugerencia { codigo_productor: string; codigo_item: string; clasificacion: 'ORG' | 'CONV' }

export function useM82Catalogo() {
  const { profile } = useAuthContext()
  const orgId = profile?.org_id ?? null
  const [bloques, setBloques] = useState<M82Bloque[]>([])
  const [items, setItems] = useState<M82Item[]>([])
  const [sugerencias, setSugerencias] = useState<M82Sugerencia[]>([])
  const [loading, setLoading] = useState(true)
  const [version, setVersion] = useState(0)
  const recargar = useCallback(() => setVersion(v => v + 1), [])

  useEffect(() => {
    if (!orgId) return
    let vivo = true
    ;(async () => {
      if (version === 0) setLoading(true)
      const [b, i, s] = await Promise.all([
        tbl('m82_bloques').select('*').eq('org_id', orgId).order('orden'),
        tbl('m82_items_catalogo').select('id, bloque_id, codigo, presentacion, clasificacion, orden, pendiente_completar').eq('org_id', orgId).eq('activo', true).order('orden'),
        tbl('m82_sugerencias_productor').select('codigo_productor, codigo_item, clasificacion').eq('org_id', orgId),
      ])
      if (!vivo) return
      const bl: M82Bloque[] = b.data ?? []
      const ordenBloque = new Map(bl.map(x => [x.id, x.orden]))
      const it: M82Item[] = (i.data ?? []).slice().sort((x: M82Item, y: M82Item) =>
        (ordenBloque.get(x.bloque_id) ?? 0) - (ordenBloque.get(y.bloque_id) ?? 0) || x.orden - y.orden)
      setBloques(bl)
      setItems(it)
      setSugerencias((s.data ?? []) as M82Sugerencia[])
      setLoading(false)
    })()
    return () => { vivo = false }
  }, [orgId, version])

  return { bloques, items, sugerencias, loading, recargar }
}

// ── Dictamen del día: qué ítems y cuántas cajas se van a enviar hoy. Uno por instalación y día; solo encargado y administrador
export interface M82DictamenDia { id: string; rancho_id: string; fecha: string; nota: string | null; items: { codigo: string; clasificacion: 'ORG' | 'CONV'; cajas: number }[] }

export async function cargarDictamenDiaM82(ranchoId: string, fecha: string): Promise<M82DictamenDia | null> {
  const { data, error } = await tbl('m82_dictamen_dia').select('id, rancho_id, fecha, nota').eq('rancho_id', ranchoId).eq('fecha', fecha).maybeSingle()
  if (error) throw error
  if (!data) return null
  const { data: its, error: e2 } = await tbl('m82_dictamen_dia_items').select('codigo, clasificacion, cajas, orden').eq('dictamen_id', data.id).order('orden')
  if (e2) throw e2
  return { ...data, items: (its ?? []).map((x: any) => ({ codigo: x.codigo, clasificacion: x.clasificacion, cajas: Number(x.cajas) })) }
}

/** Guarda el dictamen del día; guardar de nuevo el mismo día reemplaza la lista completa. `cajas` va como número. */
export async function guardarDictamenDiaM82(ranchoId: string, fecha: string, items: { codigo: string; cajas: number }[], nota: string): Promise<{ nuevo: boolean; items: number; cajas: number }> {
  const { data, error } = await rpc('m82_dictamen_dia_guardar', { p_rancho: ranchoId, p_fecha: fecha, p_items: items, p_nota: nota.trim() || null })
  if (error) throw error
  return data as { nuevo: boolean; items: number; cajas: number }
}

export async function borrarDictamenDiaM82(ranchoId: string, fecha: string): Promise<boolean> {
  const { data, error } = await rpc('m82_dictamen_dia_borrar', { p_rancho: ranchoId, p_fecha: fecha })
  if (error) throw error
  return !!data?.borrado
}

export interface M82AltaRapida { id: string; codigo: string; clasificacion: 'ORG' | 'CONV'; creado: boolean; pendiente_completar: boolean }

/** Da de alta un ítem que no está en el catálogo (queda pendiente de completar). Si ya existe y está activo, lo devuelve tal cual. */
export async function altaRapidaItemM82(codigo: string, clasificacion: 'ORG' | 'CONV', presentacion?: string): Promise<M82AltaRapida> {
  const { data, error } = await rpc('m82_item_alta_rapida', { p_codigo: codigo.trim(), p_clasificacion: clasificacion, p_presentacion: presentacion?.trim() || null })
  if (error) throw error
  return data as M82AltaRapida
}

/** Completa un ítem pendiente (presentación y bloque obligatorios; capacidad en cajas opcional). Solo encargado o administrador. */
export async function completarItemM82(itemId: string, presentacion: string, bloqueClave: string, capacidadCajas?: number | null): Promise<void> {
  const { error } = await rpc('m82_item_completar', {
    p_item: itemId, p_presentacion: presentacion.trim(), p_bloque_clave: bloqueClave, p_clasificacion: null,
    p_capacidad_cajas: capacidadCajas ?? null, p_capacidad_fuente: null,
  })
  if (error) throw error
}

/** Fruta que ha entregado un productor (historial de entregas aceptadas y sugerencias). El código se normaliza en la base. */
export interface M82ProductorFruta {
  codigo_item: string
  clasificacion: 'ORG' | 'CONV'
  presentacion: string | null
  en_catalogo: boolean
  entregas: number
  cajas: number
  ultima_fecha: string | null
  fuente: 'HISTORIAL' | 'SUGERENCIA' | 'AMBAS'
}

export async function cargarProductorFrutaM82(codigo: string): Promise<M82ProductorFruta[]> {
  const { data, error } = await rpc('m82_productor_fruta', { p_codigo: codigo })
  if (error) throw error
  return (data ?? []) as M82ProductorFruta[]
}

/** Códigos de productor activos de la organización, para autocompletar. Un código nuevo se acepta igual: la base lo aprende al guardar la entrega. */
export async function cargarProductoresM82(orgId: string): Promise<string[]> {
  const { data, error } = await tbl('m82_productores').select('codigo').eq('org_id', orgId).eq('activo', true).order('codigo')
  if (error) throw error
  return (data ?? []).map((x: { codigo: string }) => x.codigo)
}

export async function cargarEntregasM82(orgId: string, fecha: string): Promise<M82Entrega[]> {
  const { data, error } = await tbl('m82_entregas')
    .select('*, ranchos(nombre), m82_entrega_lineas(*)')
    .eq('org_id', orgId)
    .eq('fecha', fecha)
    .order('hora')
  if (error) throw error
  // Rechazadas por ítem: lo que quedó en papeletas de ingreso RECHAZADA (la línea solo conserva las aceptadas).
  // Un rechazo de recepción nace RETENIDA y no cuenta como rechazado hasta la decisión: va aparte, «por decidir».
  const rechazadas = new Map<string, number>()
  const porDecidir = new Map<string, number>()
  const ids = (data ?? []).map((e: any) => e.id as string)
  if (ids.length) {
    const { data: pap } = await tbl('m84_papeletas').select('linea_id, cajas, estado, rechazo').in('entrega_id', ids).eq('origen', 'INGRESO').in('estado', ['RECHAZADA', 'RETENIDA'])
    for (const x of pap ?? []) {
      if (x.estado === 'RECHAZADA') rechazadas.set(x.linea_id, (rechazadas.get(x.linea_id) ?? 0) + Number(x.cajas))
      else if (x.rechazo) porDecidir.set(x.linea_id, (porDecidir.get(x.linea_id) ?? 0) + Number(x.cajas))
    }
  }
  return (data ?? []).map((e: any) => ({
    ...e,
    hora: String(e.hora ?? '').slice(0, 5),
    rancho_nombre: e.ranchos?.nombre ?? '—',
    lineas: ((e.m82_entrega_lineas ?? []) as M82Linea[]).map(l => ({ ...l, cajas_rechazadas: rechazadas.get(l.id) ?? 0, cajas_por_decidir: porDecidir.get(l.id) ?? 0 })).sort((a, b) => a.orden - b.orden),
  }))
}

export function useM82Entregas(fecha: string) {
  const { profile } = useAuthContext()
  const orgId = profile?.org_id ?? null
  const [entregas, setEntregas] = useState<M82Entrega[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refetch = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    try {
      setEntregas(await cargarEntregasM82(orgId, fecha))
      setError(null)
    } catch (e: any) {
      setError(e?.message ?? 'Error al cargar')
    } finally {
      setLoading(false)
    }
  }, [orgId, fecha])

  useEffect(() => { refetch() }, [refetch])

  return { entregas, loading, error, refetch }
}

export interface NuevaEntregaM82 {
  orgId: string
  rancho_id: string
  fecha: string
  hora: string
  empresa: string
  codigo_productor: string
  /** Limpieza del vehículo (BE, L, LP): primer paso de la entrega, va en el mismo alta. */
  limp_be: boolean
  limp_l: boolean
  limp_lp: boolean
  lineas: { codigo: string; cajas: number }[]
}

/** Crea la entrega en precaptura (con BE, L y LP) y sus líneas. Si las líneas fallan, borra la entrega (sigue en precaptura). */
export async function crearEntregaM82(n: NuevaEntregaM82): Promise<string> {
  const { data, error } = await tbl('m82_entregas').insert({
    org_id: n.orgId,
    rancho_id: n.rancho_id,
    fecha: n.fecha,
    hora: n.hora,
    empresa: n.empresa.trim(),
    codigo_productor: n.codigo_productor.trim(),
    limp_be: n.limp_be,
    limp_l: n.limp_l,
    limp_lp: n.limp_lp,
  }).select('id').single()
  if (error) throw error
  const id: string = data.id
  const { error: e2 } = await tbl('m82_entrega_lineas').insert(
    n.lineas.map((l, i) => ({ org_id: n.orgId, entrega_id: id, codigo: l.codigo, cajas_declaradas: l.cajas, orden: i + 1 })),
  )
  if (e2) {
    await tbl('m82_entregas').delete().eq('id', id)
    throw e2
  }
  return id
}

export interface DictamenM82 {
  estado: Exclude<M82Estado, 'PRECAPTURA'>
  cajas: Record<string, number>   // linea_id -> cajas físicas
  limp_be: boolean | null
  limp_l: boolean | null
  limp_lp: boolean | null
  pase_anden: boolean
  observaciones: string
  /** linea_id → motivo del cambio de un conteo ya capturado (obligatorio, mínimo 3 caracteres, para cada renglón que cambie). */
  motivos?: Record<string, string>
}

/** Un renglón ya contado solo cambia con motivo (R03): el servidor rechaza el guardado directo con M82_CONTEO_MOTIVO. */
export function conteoCambiado(l: M82Linea, nuevo: number | undefined): boolean {
  return nuevo != null && l.cajas_confirmadas != null && nuevo !== l.cajas_confirmadas
}

/** Guarda cajas físicas y verificación del vehículo; al final cambia el estado (la BD valida la transición).
 *  Primer conteo: escritura directa como siempre. Conteo ya capturado que cambia: `m82_corregir_conteo` con motivo. */
export async function dictaminarEntregaM82(entrega: M82Entrega, d: DictamenM82, soloDatos = false): Promise<void> {
  for (const l of entrega.lineas) {
    const c = d.cajas[l.id]
    if (c == null || c === l.cajas_confirmadas) continue
    if (l.cajas_confirmadas != null) { await corregirConteoM82(l.id, c, d.motivos?.[l.id] ?? ''); continue }
    const { error } = await tbl('m82_entrega_lineas').update({ cajas_confirmadas: c }).eq('id', l.id)
    if (error) throw error
  }
  const { error: e1 } = await tbl('m82_entregas').update({
    limp_be: d.limp_be,
    limp_l: d.limp_l,
    limp_lp: d.limp_lp,
    pase_anden: d.pase_anden,
    observaciones: d.observaciones.trim() || null,
  }).eq('id', entrega.id)
  if (e1) throw e1
  if (soloDatos) return
  const { error: e2 } = await tbl('m82_entregas').update({ estado: d.estado }).eq('id', entrega.id)
  if (e2) throw e2
}

export interface ResultadoCorregirConteoM82 { linea_id: string; cajas_previa: number; cajas_nueva: number; cambio: boolean }

/** Corrige las cajas físicas de un renglón ya contado, con motivo. Con la entrega aceptada el servidor delega en la corrección de recepción (solo administrador). */
export async function corregirConteoM82(linea: string, cajas: number, motivo: string): Promise<ResultadoCorregirConteoM82> {
  const { data, error } = await rpc('m82_corregir_conteo', { p_linea: linea, p_cajas: cajas, p_motivo: motivo.trim() })
  if (error) throw error
  return data as ResultadoCorregirConteoM82
}

/** Pone las cajas físicas = declaradas en los renglones sin conteo (todos los de la entrega o solo los de `lineas`). No toca los ya contados. */
export async function confirmarCoincidenciasM82(entrega: string, lineas?: string[] | null): Promise<{ confirmados: number; sin_conteo: number }> {
  const { data, error } = await rpc('m82_confirmar_coincidencias', { p_entrega: entrega, p_lineas: lineas && lineas.length ? lineas : null })
  if (error) throw error
  return data as { confirmados: number; sin_conteo: number }
}

export interface M82ConteoHistorial {
  id: string; linea_id: string; codigo: string; cajas_previa: number | null; cajas_nueva: number; motivo: string | null
  origen: 'CORRECCION' | 'SISTEMA'; usuario_id: string | null; en: string; usuario?: string
}

/** Historial de conteo de un renglón (más reciente primero). Solo lectura. */
export async function cargarHistorialConteoM82(linea: string): Promise<M82ConteoHistorial[]> {
  const { data, error } = await tbl('m82_conteo_historial').select('id, linea_id, codigo, cajas_previa, cajas_nueva, motivo, origen, usuario_id, en').eq('linea_id', linea).order('en', { ascending: false })
  if (error) throw error
  const filas = (data ?? []) as M82ConteoHistorial[]
  const ids = Array.from(new Set(filas.map(x => x.usuario_id).filter(Boolean))) as string[]
  const nombres: Record<string, string> = {}
  if (ids.length) { const { data: p } = await tbl('profiles').select('id, nombre_completo').in('id', ids); for (const x of p ?? []) nombres[x.id] = x.nombre_completo ?? '' }
  return filas.map(x => ({ ...x, usuario: x.usuario_id ? nombres[x.usuario_id] ?? '' : '' }))
}

export interface RechazoM82 { linea_id: string; cajas: number; motivo: string; disposicion: string }
export interface ResultadoAceptarM82 { estado: string; rechazados: number; cajas_rechazadas: number; cajas_aceptadas: number }

/** Acepta la entrega rechazando cajas de algunos ítems (papeleta por lo rechazado, en una sola operación). `cajas` va como número. */
export async function aceptarConRechazosM82(entrega: M82Entrega, d: DictamenM82, rechazos: RechazoM82[]): Promise<ResultadoAceptarM82> {
  await dictaminarEntregaM82(entrega, d, true)  // guarda cajas físicas, limpieza y observaciones; el estado lo pone la RPC
  const { data, error } = await rpc('m82_aceptar_con_rechazos', { p_entrega: entrega.id, p_rechazos: rechazos })
  if (error) throw error
  return data as ResultadoAceptarM82
}

/** `estado` = 'RETENIDA': las papeletas del rechazo esperan validación (`por_validar`) y la decisión del administrador. */
export interface ResultadoRechazoM82 { estado?: 'RECHAZADA' | 'RETENIDA'; por_validar?: number; papeletas_previas?: number; [k: string]: unknown }

/** Rechaza toda la entrega con papeleta por ítem (RPC). Las papeletas nacen retenidas: valida el encargado y decide el administrador en Producto No Conforme. */
export async function rechazarEntregaM82(entrega: M82Entrega, d: DictamenM82, motivo: string, disposicion: string): Promise<ResultadoRechazoM82> {
  await dictaminarEntregaM82(entrega, d, true)
  const { data, error } = await rpc('m82_rechazar_entrega', { p_entrega: entrega.id, p_motivo: motivo.trim(), p_disposicion: disposicion.trim() })
  if (error) throw error
  return (data ?? {}) as ResultadoRechazoM82
}

export async function borrarEntregaM82(id: string): Promise<void> {
  const { error } = await tbl('m82_entregas').delete().eq('id', id).eq('estado', 'PRECAPTURA')
  if (error) throw error
}

/** Traduce los errores del servidor a mensajes para el usuario. `codigo` = 'FIRMA_REQUERIDA' deja a la pantalla ofrecer «Ir a mi perfil». */
export function mensajeErrorM82(e: any): { tipo: 'warning' | 'error'; texto: string; codigo?: string } {
  const msg: string = e?.message ?? String(e ?? '')
  const tabla: [string, 'warning' | 'error', string][] = [
    ['FECHA_SOLO_HOY', 'warning', 'Solo puedes registrar con la fecha de hoy'],
    ['M82_ITEM_DESCONOCIDO', 'error', 'Ese ítem no está en el catálogo'],
    ['antes de capturar la fruta', 'warning', 'Verifica la limpieza del vehículo (BE, L y LP) antes de capturar la fruta'],
    ['M82_VEHICULO_SIN_VERIFICAR', 'warning', 'Marca BE, L y LP antes de aceptar'],
    ['M82_PLAGA', 'error', 'Con presencia de plaga la carga no se recibe'],
    ['M82_CAJAS_SIN_CONFIRMAR', 'warning', 'Confirma las cajas físicas de cada ítem'],
    ['M82_SIN_ITEMS', 'warning', 'Agrega al menos un ítem'],
    ['M82_ENTREGA_CERRADA', 'warning', 'La entrega ya tiene dictamen; solo se editan observaciones'],
    ['M82_PAPELETA_ABIERTA', 'warning', 'La entrega tiene papeletas de no conforme sin dictamen; dictamínalas en Producto No Conforme'],
    ['M82_RECHAZO_CAJAS_PAPELETA', 'warning', 'Las cajas de una papeleta ya no son las de su ítem; termina el dictamen en Producto No Conforme.'],
    ['M82_RECHAZO_CAJAS', 'warning', 'Las cajas rechazadas de cada ítem deben ser un número entero entre 1 y sus cajas físicas'],
    ['M82_RECHAZO_LIBERADA', 'warning', 'La entrega ya tiene fruta liberada; termina el dictamen en Producto No Conforme'],
    ['M82_RECHAZO: Un ítem viene dos veces', 'warning', 'Un ítem aparece dos veces en la lista de rechazos'],
    ['M84_DUPLICADA', 'warning', 'La entrega ya tiene sus papeletas de no conforme'],
    ['M82_TRANSICION', 'warning', 'Ese cambio de estado no está permitido'],
    ['FIRMA_REQUERIDA', 'warning', 'Primero registra tu firma en tu perfil'],
    // Producto No Conforme en tres pasos (van antes de la rama genérica de permisos: dos llegan con 42501).
    ['M82_RECHAZO_M84', 'warning', 'Una entrega retenida se rechaza en Producto No Conforme: valida el encargado y decide el administrador'],
    ['M84_SIN_VALIDAR', 'warning', 'Primero la valida el encargado con su firma'],
    ['M84_MISMA_PERSONA', 'warning', 'Quien validó la papeleta no puede decidirla: decide otro administrador'],
    ['M84_VALIDA_ENCARGADO', 'warning', 'La organización tiene encargado: la retención la valida el encargado'],
  ]
  for (const [clave, tipo, texto] of tabla) if (msg.includes(clave)) return { tipo, texto, codigo: clave }
  if (e?.code === '42501' || msg.includes('42501') || msg.includes('FORBIDDEN')) {
    const srv = /FORBIDDEN:\s*(.*)$/s.exec(msg)?.[1]?.trim()
    if (srv) return { tipo: 'warning', texto: srv }
    return { tipo: 'warning', texto: 'No tienes permiso para rechazar esta entrega; una entrega retenida solo la rechaza el encargado o el administrador' }
  }
  const m = /((?:M82|M84|M87)_[A-Z_]+|FORBIDDEN|VALOR_INVALIDO):\s*(.*)$/s.exec(msg)
  if (m) return { tipo: m[1] === 'FORBIDDEN' ? 'error' : 'warning', texto: m[2].trim() }
  if (msg.includes('TEXTO_MUY_LARGO')) return { tipo: 'warning', texto: msg.replace(/^.*TEXTO_MUY_LARGO:\s*/, '') }
  if (msg.includes('row-level security')) return { tipo: 'error', texto: 'No tienes permiso para esta instalación' }
  return { tipo: 'error', texto: msg || 'Error al guardar' }
}

// ── Hoja del día (instalación + fecha + empresa): firmas al final, en orden Realiza → Revisa → Verifica
export type M82RolHoja = 'REALIZA' | 'REVISA' | 'VERIFICA'
export interface M82FirmaHoja { rol: M82RolHoja; profile_id: string; nombre: string; firmado_en: string; sello: string; al_dia: boolean; firma_png: string }
export interface M82Hoja { rancho_id: string; empresa: string; aceptadas: number; pendientes: number; contenido_sha256: string; firmas: M82FirmaHoja[] }

export async function cargarHojasM82(ranchos: string[], fecha: string): Promise<M82Hoja[]> {
  const out: M82Hoja[] = []
  for (const r of ranchos) {
    const { data, error } = await rpc('m82_hojas_dia', { p_rancho: r, p_fecha: fecha })
    if (error) throw error
    for (const h of data ?? []) out.push({ ...h, rancho_id: r, firmas: (h.firmas ?? []) as M82FirmaHoja[] })
  }
  return out
}

export async function firmarHojaM82(h: M82Hoja, fecha: string, rol: M82RolHoja) {
  const { error } = await rpc('m82_hoja_firmar', { p_rancho: h.rancho_id, p_fecha: fecha, p_empresa: h.empresa, p_rol: rol, p_contenido_sha256: h.contenido_sha256 })
  if (error) throw error
}

export interface M82AutoGrupo { empresa?: string; codigo: string; presentacion: string | null; clasificacion: string; capacidad: number | null; armadas: number[]; tarimas?: string[]; remanente: number; falta: number | null; espera_capacidad?: boolean }
/** Al aceptar: arma las tarimas completas posibles del ítem con el saldo liberado en orden de llegada (PEPS, entre folios y productores) y deja el remanente en consolidación. */
export async function autoArmarM82(entregaId: string): Promise<M82AutoGrupo[]> {
  const { data, error } = await rpc('m87_auto_armar', { p_entrega: entregaId })
  if (error) throw error
  return (data?.grupos ?? []) as M82AutoGrupo[]
}

export interface M82Firmante { profile_id: string; nombre: string; rol_usuario: string; revisa: boolean; verifica: boolean }
export async function cargarFirmantesM82(orgId: string, rancho: string): Promise<M82Firmante[]> {
  const [p, f] = await Promise.all([
    tbl('profiles').select('id, nombre_completo, rol, activo').eq('org_id', orgId),
    tbl('m82_firmantes').select('profile_id, rol').eq('rancho_id', rancho),
  ])
  if (p.error) throw p.error
  const des = (f.data ?? []) as { profile_id: string; rol: string }[]
  return ((p.data ?? []) as any[]).filter(x => x.activo !== false).map(x => ({
    profile_id: x.id, nombre: x.nombre_completo ?? '', rol_usuario: x.rol,
    revisa: des.some(d => d.profile_id === x.id && d.rol === 'REVISA'), verifica: des.some(d => d.profile_id === x.id && d.rol === 'VERIFICA'),
  })).sort((a, b) => a.nombre.localeCompare(b.nombre))
}
export async function designarFirmanteM82(rancho: string, profile: string, rol: 'REVISA' | 'VERIFICA', activo: boolean) {
  const { error } = await rpc('m82_firmante_designar', { p_rancho: rancho, p_profile: profile, p_rol: rol, p_activo: activo })
  if (error) throw error
}
