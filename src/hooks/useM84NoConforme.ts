// M84 · Producto no conforme (papeleta PRO-07). Escritura solo por RPC.
import { useState, useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuthContext } from '@/context/AuthContext'

const tbl = (name: string) => (supabase as any).from(name)
const rpc = (fn: string, args: Record<string, unknown>) => (supabase as any).rpc(fn, args)

export type EstadoPapeleta = 'RETENIDA' | 'LIBERADA' | 'RECHAZADA'

export interface M84Papeleta {
  id: string
  rancho_id: string
  origen: 'INGRESO' | 'POSTERIOR'
  entrega_id: string
  linea_id: string
  empresa: string
  codigo: string
  embalaje: string
  cajas: number
  retenida_en: string
  fecha: string
  motivo: string
  retiene_nombre: string
  estado: EstadoPapeleta
  dictamen_en: string | null
  dictamen: string | null
  libera_nombre: string | null
  disposicion: string | null
  /** Consecutivo por organización; lo asigna la base. */
  folio: number | null
  /** Papeleta nacida de un rechazo de recepción (parcial o total); nulo = retención. */
  rechazo: 'PARCIAL' | 'TOTAL' | null
  validada_en: string | null
  validada_por: string | null
  valida_nombre: string | null
  valida_nota: string | null
}

/** Firma de un paso de la papeleta (m84_firmas). `firma_png` ya viene como data:image/png;base64. */
export interface M84Firma {
  papeleta_id: string
  paso: 'VALIDA' | 'DECIDE'
  nombre_firmante: string
  rol_usuario: string
  firma_png: string
  firma_sha256: string
  firmado_en: string
}

/** Estado que ve el usuario: una RETENIDA está «por validar» hasta que el encargado firma, y luego «por decidir». */
export type EstadoPantallaM84 = 'POR_VALIDAR' | 'POR_DECIDIR' | 'LIBERADA' | 'RECHAZADA'
export function estadoPantallaM84(p: { estado: string; validada_en?: string | null }): EstadoPantallaM84 {
  if (p.estado === 'LIBERADA') return 'LIBERADA'
  if (p.estado === 'RECHAZADA') return 'RECHAZADA'
  return p.validada_en ? 'POR_DECIDIR' : 'POR_VALIDAR'
}
export const TEXTO_ESTADO_M84: Record<EstadoPantallaM84, string> = {
  POR_VALIDAR: 'Por validar', POR_DECIDIR: 'Por decidir', LIBERADA: 'Liberada', RECHAZADA: 'Rechazada',
}
export const ROL_FIRMA_M84: Record<string, string> = { asesor_tecnico: 'Encargado', admin_org: 'Administrador', super_admin: 'Administrador', operario: 'Operario' }

/** `bytea` leído directo de la tabla llega en hexadecimal (\x…): se convierte una sola vez a data:image/png;base64. */
function pngDeBytea(v: unknown): string {
  const t = String(v ?? '')
  if (t.startsWith('data:')) return t
  const hex = t.replace(/^\\x/, '')
  if (!hex || hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) return ''
  let bin = ''
  for (let i = 0; i < hex.length; i += 2) bin += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16))
  return `data:image/png;base64,${btoa(bin)}`
}

/** Firmas (valida y decide) de las papeletas indicadas, por papeleta. Las anteriores al flujo de tres pasos no tienen. */
export async function cargarFirmasM84(ids: string[]): Promise<Record<string, M84Firma[]>> {
  const r: Record<string, M84Firma[]> = {}
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await tbl('m84_firmas')
      .select('papeleta_id, paso, nombre_firmante, rol_usuario, firma_png, firma_sha256, firmado_en')
      .in('papeleta_id', ids.slice(i, i + 100))
    if (error) throw error
    for (const f of data ?? []) (r[f.papeleta_id] ??= []).push({ ...f, firma_png: pngDeBytea(f.firma_png) })
  }
  return r
}

/** ¿La organización tiene encargado activo? (si lo tiene, la retención la valida él y no el administrador). */
export async function hayEncargadoActivoM84(orgId: string): Promise<boolean> {
  const { data, error } = await tbl('profiles').select('id').eq('org_id', orgId).eq('rol', 'asesor_tecnico').or('activo.is.null,activo.eq.true').limit(1)
  if (error) throw error
  return (data ?? []).length > 0
}

/** Entregas de M82 en RETENIDA que aún no tienen papeletas. */
export interface M84EntregaRetenida {
  id: string
  rancho_id: string
  fecha: string
  hora: string
  empresa: string
  codigo_productor: string
  observaciones: string | null
  lineas: { codigo: string; cajas: number }[]
}

/** Fruta aceptada que se puede retener después. */
export interface M84LineaAceptada {
  linea_id: string
  rancho_id: string
  fecha: string
  hora: string
  empresa: string
  codigo_productor: string
  codigo: string
  cajas: number
  retenidas: number
}

export function useM84Papeletas() {
  const { profile } = useAuthContext()
  const orgId = profile?.org_id ?? null
  const [papeletas, setPapeletas] = useState<M84Papeleta[]>([])
  const [firmas, setFirmas] = useState<Record<string, M84Firma[]>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refetch = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    try {
      const desde = new Date(Date.now() - 30 * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' })
      const [abiertas, recientes] = await Promise.all([
        tbl('m84_papeletas').select('*').eq('org_id', orgId).eq('estado', 'RETENIDA').order('retenida_en', { ascending: false }),
        tbl('m84_papeletas').select('*').eq('org_id', orgId).neq('estado', 'RETENIDA').gte('fecha', desde).order('dictamen_en', { ascending: false }),
      ])
      if (abiertas.error) throw abiertas.error
      if (recientes.error) throw recientes.error
      const todas: M84Papeleta[] = [...(abiertas.data ?? []), ...(recientes.data ?? [])]
      setPapeletas(todas)
      setError(null)
      // Las firmas no detienen la lista: si no cargan, las papeletas se ven sin ellas.
      try { setFirmas(await cargarFirmasM84(todas.filter(p => p.validada_en).map(p => p.id))) } catch { setFirmas({}) }
    } catch (e: any) {
      setError(e?.message ?? 'Error al cargar')
    } finally {
      setLoading(false)
    }
  }, [orgId])

  useEffect(() => { refetch() }, [refetch])
  return { papeletas, firmas, loading, error, refetch }
}

export async function cargarOrigenesM84(orgId: string): Promise<{ retenidas: M84EntregaRetenida[]; aceptadas: M84LineaAceptada[] }> {
  const desde = new Date(Date.now() - 7 * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' })
  const [ret, acc, pap] = await Promise.all([
    tbl('m82_entregas').select('id, rancho_id, fecha, hora, empresa, codigo_productor, observaciones, m82_entrega_lineas(codigo, cajas_declaradas, cajas_confirmadas)')
      .eq('org_id', orgId).eq('estado', 'RETENIDA').order('fecha', { ascending: false }),
    tbl('m82_entregas').select('id, rancho_id, fecha, hora, empresa, codigo_productor, m82_entrega_lineas(id, codigo, cajas_confirmadas)')
      .eq('org_id', orgId).eq('estado', 'ACEPTADA').gte('fecha', desde).order('fecha', { ascending: false }),
    tbl('m84_papeletas').select('entrega_id, linea_id, origen, cajas, estado').eq('org_id', orgId),
  ])
  if (ret.error) throw ret.error
  if (acc.error) throw acc.error
  const papel: any[] = pap.data ?? []
  const conIngreso = new Set(papel.filter((p) => p.origen === 'INGRESO').map((p) => p.entrega_id))
  const retenidasPorLinea = new Map<string, number>()
  for (const p of papel) if (p.origen === 'POSTERIOR' && p.estado !== 'LIBERADA')
    retenidasPorLinea.set(p.linea_id, (retenidasPorLinea.get(p.linea_id) ?? 0) + p.cajas)
  const retenidas: M84EntregaRetenida[] = (ret.data ?? []).filter((e: any) => !conIngreso.has(e.id)).map((e: any) => ({
    ...e, hora: String(e.hora ?? '').slice(0, 5),
    lineas: (e.m82_entrega_lineas ?? []).map((l: any) => ({ codigo: l.codigo, cajas: l.cajas_confirmadas ?? l.cajas_declaradas })),
  }))
  const aceptadas: M84LineaAceptada[] = []
  for (const e of acc.data ?? []) for (const l of e.m82_entrega_lineas ?? []) {
    const ret = retenidasPorLinea.get(l.id) ?? 0
    if ((l.cajas_confirmadas ?? 0) - ret > 0) aceptadas.push({
      linea_id: l.id, rancho_id: e.rancho_id, fecha: e.fecha, hora: String(e.hora ?? '').slice(0, 5), empresa: e.empresa,
      codigo_productor: e.codigo_productor, codigo: l.codigo, cajas: l.cajas_confirmadas, retenidas: ret,
    })
  }
  return { retenidas, aceptadas }
}

export async function retenerIngresoM84(entrega: string, motivo: string, retiene: string): Promise<number> {
  const { data, error } = await rpc('m84_retener_ingreso', { p_entrega: entrega, p_motivo: motivo, p_retiene: retiene })
  if (error) throw error
  return data as number
}

export async function retenerPosteriorM84(linea: string, cajas: number, motivo: string, retiene: string): Promise<string> {
  const { data, error } = await rpc('m84_retener_posterior', { p_linea: linea, p_cajas: cajas, p_motivo: motivo, p_retiene: retiene })
  if (error) throw error
  return data as string
}

/** El encargado valida la retención con su firma (el administrador solo si la organización no tiene encargado activo). */
export async function validarM84(papeleta: string, nota?: string | null): Promise<{ folio: number | null; estado: 'RETENIDA'; validada: true; validada_en: string; valida_nombre: string }> {
  const { data, error } = await rpc('m84_validar', { p_papeleta: papeleta, p_nota: nota?.trim() || null })
  if (error) throw error
  return data
}

/** El administrador decide con su firma. Sin `libera` el servidor usa el nombre del perfil; sin `disposicion` vale la propuesta en recepción. */
export async function dictaminarM84(p: {
  papeleta: string; resultado: 'LIBERADA' | 'RECHAZADA'; dictamen: string; libera?: string | null; disposicion?: string | null
}): Promise<{ estado: string; entrega: string | null; folio: number | null }> {
  const { data, error } = await rpc('m84_dictaminar', {
    p_papeleta: p.papeleta, p_resultado: p.resultado, p_dictamen: p.dictamen, p_libera: p.libera?.trim() || null, p_disposicion: p.disposicion?.trim() || null,
  })
  if (error) throw error
  return data
}

/** Traduce el error del servidor: muestra su texto sin el código. `codigo` deja a la pantalla reaccionar (firma, recarga). */
export function mensajeErrorM84(e: any): { tipo: 'warning' | 'error'; texto: string; codigo: string | null } {
  const msg: string = e?.message ?? String(e ?? '')
  const m = /(M8[234]_[A-Z_]+|FIRMA_REQUERIDA|FORBIDDEN|VALOR_INVALIDO):\s*(.*)$/s.exec(msg)
  if (m) return { tipo: m[1] === 'FORBIDDEN' ? 'error' : 'warning', texto: m[2].trim(), codigo: m[1] }
  return { tipo: 'error', texto: msg || 'Error al guardar', codigo: null }
}
