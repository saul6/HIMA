// M83 · Prefrío por grupo y turbina (formato PRO-04). Escritura solo por RPC (m83_iniciar / m83_finalizar / m83_cancelar).
import { useState, useEffect, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuthContext } from '@/context/AuthContext'
import { tarimaValidada } from '@/hooks/useM87Tarimas'

export { isoDesdeHoraLocal, horaLocal, fechaLocal, duracionHHMM, fmtTemp } from '@/lib/pdf/m83/formatoPrefrio'

const tbl = (name: string) => (supabase as any).from(name)
const rpc = (fn: string, args: Record<string, unknown>) => (supabase as any).rpc(fn, args)

export type Unidad = 'C' | 'F'

export interface M83Config { camara_nombre: string; turbinas_conv: number[]; turbinas_org: number[]
  /** null = regla del 40 %; 1 = solo la tarima tapón (la última que entra). */
  muestra_tarimas: number | null; capacidad_turbina: number; aviso_turbina: number }

export interface M83Disponible {
  linea_id: string
  entrega_id: string
  fecha: string
  hora: string
  empresa: string
  codigo_productor: string
  codigo: string
  presentacion: string | null
  fruta: string | null
  clasificacion: 'ORG' | 'CONV'
  cajas_confirmadas: number
  asignadas: number
  saldo: number
}

export interface M83Salida {
  id: string
  salida_en: string
  tarimas: number
  cajas: number
  temp_salida_valor: number
  temp_salida_unidad: Unidad
  duracion_min: number
}

export interface M83Grupo {
  id: string
  rancho_id: string
  empresa: string
  codigo: string
  fruta: string | null
  presentacion: string
  clasificacion: 'ORG' | 'CONV'
  camara: string
  turbina: number
  tarimas: number
  cajas: number
  entrada_en: string | null
  fecha: string | null
  combinada: boolean
  modo_temp: 'GUIADO' | 'COMPACTO'
  temp_entrada_valor: number
  temp_entrada_unidad: Unidad
  muestra_minima: number
  estado: 'POR_ENTRAR' | 'EN_PRE_FRIO' | 'FINALIZADO' | 'CANCELADO'
  creado_por: string | null
  salidas: M83Salida[]
  tarimas_det: { tarima_id: string; numero: number; salio: boolean }[]
  quedan_tarimas: number
  quedan_cajas: number
}

function normalizar(g: any): M83Grupo {
  const salidas: M83Salida[] = ((g.m83_salidas ?? []) as M83Salida[]).slice()
    .sort((a, b) => a.salida_en.localeCompare(b.salida_en))
  const st = salidas.reduce((a, s) => a + s.tarimas, 0)
  const sc = salidas.reduce((a, s) => a + s.cajas, 0)
  return {
    ...g,
    temp_entrada_valor: Number(g.temp_entrada_valor),
    salidas: salidas.map((s) => ({ ...s, temp_salida_valor: Number(s.temp_salida_valor) })),
    tarimas_det: ((g.m83_grupo_tarimas ?? []) as any[]).map(x => ({ tarima_id: x.tarima_id, numero: x.m87_tarimas?.numero ?? 0, salio: !!x.salida_id })).sort((a, b) => a.numero - b.numero),
    quedan_tarimas: g.tarimas - st,
    quedan_cajas: g.cajas - sc,
  }
}

const SELECT_GRUPO = '*, m83_salidas(id, salida_en, tarimas, cajas, temp_salida_valor, temp_salida_unidad, duracion_min), m83_grupo_tarimas(tarima_id, salida_id, m87_tarimas(numero))'

export async function cargarGruposM83(orgId: string, fecha: string): Promise<M83Grupo[]> {
  const { data, error } = await tbl('m83_grupos').select(SELECT_GRUPO)
    .eq('org_id', orgId).eq('fecha', fecha).neq('estado', 'CANCELADO').order('entrada_en')
  if (error) throw error
  return (data ?? []).map(normalizar)
}

export function useM83Prefrio(fecha: string) {
  const { profile } = useAuthContext()
  const orgId = profile?.org_id ?? null
  const [activos, setActivos] = useState<M83Grupo[]>([])
  const [porEntrar, setPorEntrar] = useState<M83Grupo[]>([])
  const [delDia, setDelDia] = useState<M83Grupo[]>([])
  const [config, setConfig] = useState<M83Config>({ camara_nombre: 'Cámara de prefrío', turbinas_conv: [1, 2, 3], turbinas_org: [4], muestra_tarimas: null, capacidad_turbina: 12, aviso_turbina: 9 })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refetch = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    try {
      const [a, d, c, pe, pa] = await Promise.all([
        tbl('m83_grupos').select(SELECT_GRUPO).eq('org_id', orgId).eq('estado', 'EN_PRE_FRIO').order('entrada_en'),
        cargarGruposM83(orgId, fecha),
        tbl('m83_config').select('camara_nombre, turbinas_conv, turbinas_org').eq('org_id', orgId).maybeSingle(),
        tbl('m83_grupos').select(SELECT_GRUPO).eq('org_id', orgId).eq('estado', 'POR_ENTRAR').order('declarado_en'),
        tbl('m83_parametros').select('muestra_tarimas, capacidad_turbina, aviso_turbina').eq('org_id', orgId).maybeSingle(),
      ])
      if (a.error) throw a.error
      setActivos((a.data ?? []).map(normalizar))
      setPorEntrar((pe.data ?? []).map(normalizar))
      setDelDia(d)
      setConfig(prev => ({ ...prev, ...(c.data ?? {}), ...(pa.data ?? {}) }))
      setError(null)
    } catch (e: any) {
      setError(e?.message ?? 'Error al cargar')
    } finally {
      setLoading(false)
    }
  }, [orgId, fecha])

  useEffect(() => { refetch() }, [refetch])

  return { activos, porEntrar, delDia, config, loading, error, refetch }
}

export async function cargarDisponiblesM83(ranchoId: string): Promise<M83Disponible[]> {
  const { data, error } = await rpc('m83_disponibles', { p_rancho: ranchoId, p_dias: 3 })
  if (error) throw error
  return (data ?? []).map((d: any) => ({ ...d, hora: String(d.hora ?? '').slice(0, 5) }))
}

export interface Lectura { tarima: string; posicion: 'SUPERIOR' | 'MEDIO' | 'INFERIOR'; valor: number }

export async function iniciarPrefrioM83(p: {
  rancho: string; turbina: number; tarimas: number; origen: { linea_id: string; cajas: number }[]
  unidad: Unidad; lecturas?: Lectura[] | null; temp?: number | null; entradaEn?: string | null
}): Promise<string> {
  const { data, error } = await rpc('m83_iniciar', {
    p_rancho: p.rancho, p_turbina: p.turbina, p_tarimas: p.tarimas, p_origen: p.origen, p_unidad: p.unidad,
    p_lecturas: p.lecturas && p.lecturas.length ? p.lecturas : null,
    p_temp: p.lecturas && p.lecturas.length ? null : p.temp ?? null,
    p_entrada_en: p.entradaEn ?? null,
  })
  if (error) throw error
  return data as string
}

/** Captura intermedia a la entrada: tarimas, cajas, turbina y temperatura de entrada. Queda POR_ENTRAR. */
export async function declararEntradaM83(p: {
  rancho: string; turbina: number; tarimas: number; origen: { linea_id: string; cajas: number }[]
  unidad: Unidad; lecturas?: Lectura[] | null; temp?: number | null
}): Promise<string> {
  const { data, error } = await rpc('m83_declarar', {
    p_rancho: p.rancho, p_turbina: p.turbina, p_tarimas: p.tarimas, p_origen: p.origen, p_unidad: p.unidad,
    p_lecturas: p.lecturas && p.lecturas.length ? p.lecturas : null,
    p_temp: p.lecturas && p.lecturas.length ? null : p.temp ?? null,
  })
  if (error) throw error
  return data as string
}

export interface M83TarimaDisp { id: string; numero: number; codigo: string; presentacion: string; fruta: string | null; clasificacion: 'ORG' | 'CONV'; empresa: string; codigo_productor: string; estado: string; cajas: number }

/** Tarimas armadas o en conservador que pueden entrar a prefrío. */
export async function cargarTarimasDispM83(ranchoId: string): Promise<M83TarimaDisp[]> {
  // Solo tarimas validadas físicamente (T05); `*` para no fallar con una base anterior a la validación.
  const { data, error } = await tbl('m87_tarimas').select('*, m87_aportaciones(cajas, vigente)')
    .eq('rancho_id', ranchoId).in('estado', ['ARMADA', 'EN_CONSERVADOR']).order('numero')
  if (error) throw error
  return (data ?? []).filter(tarimaValidada).map((x: any) => ({ ...x, cajas: (x.m87_aportaciones ?? []).filter((a: any) => a.vigente).reduce((a: number, b: any) => a + b.cajas, 0) }))
}

export async function declararTarimasM83(p: { rancho: string; turbina: number; tarimas: string[]; unidad: Unidad; lecturas?: Lectura[] | null; temp?: number | null }): Promise<string> {
  const { data, error } = await rpc('m83_declarar_tarimas', {
    p_rancho: p.rancho, p_turbina: p.turbina, p_tarimas: p.tarimas, p_unidad: p.unidad,
    p_lecturas: p.lecturas && p.lecturas.length ? p.lecturas : null, p_temp: p.lecturas && p.lecturas.length ? null : p.temp ?? null,
  })
  if (error) throw error
  return data as string
}

export async function finalizarTarimasM83(p: { grupo: string; tarimas: string[]; temp: number; unidad: Unidad; salidaEn?: string | null }) {
  const { data, error } = await rpc('m83_finalizar_tarimas', { p_grupo: p.grupo, p_tarimas: p.tarimas, p_temp: p.temp, p_unidad: p.unidad, p_salida_en: p.salidaEn ?? null })
  if (error) throw error
  return data as { duracion_min: number; finalizado: boolean; quedan_tarimas: number }
}

/** Iniciar prefrío: solo la hora de entrada. */
export async function iniciarGrupoM83(grupo: string, entradaEn?: string | null): Promise<string> {
  const { data, error } = await rpc('m83_iniciar_grupo', { p_grupo: grupo, p_entrada_en: entradaEn ?? null })
  if (error) throw error
  return data as string
}

export async function finalizarPrefrioM83(p: {
  grupo: string; tarimas: number; cajas: number; temp: number; unidad: Unidad; salidaEn?: string | null
}): Promise<{ duracion_min: number; finalizado: boolean; quedan_tarimas: number; quedan_cajas: number }> {
  const { data, error } = await rpc('m83_finalizar', {
    p_grupo: p.grupo, p_tarimas: p.tarimas, p_cajas: p.cajas, p_temp: p.temp, p_unidad: p.unidad, p_salida_en: p.salidaEn ?? null,
  })
  if (error) throw error
  return data
}

export async function cancelarPrefrioM83(grupo: string, motivo: string): Promise<void> {
  const { error } = await rpc('m83_cancelar', { p_grupo: grupo, p_motivo: motivo })
  if (error) throw error
}

export function mensajeErrorM83(e: any): { tipo: 'warning' | 'error'; texto: string } {
  const msg: string = e?.message ?? String(e ?? '')
  const m = /(M83_[A-Z_]+|FORBIDDEN|VALOR_INVALIDO):\s*(.*)$/s.exec(msg)
  if (m) return { tipo: m[1] === 'FORBIDDEN' ? 'error' : 'warning', texto: m[2].trim() }
  return { tipo: 'error', texto: msg || 'Error al guardar' }
}
