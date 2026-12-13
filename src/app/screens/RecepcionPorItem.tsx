// M82 · Recepción diaria de fruta por ítem. Captura de 5 datos (fecha, hora, productor, ítem, cajas);
// el bloque de la hoja y ORG/CONV salen del catálogo. Precaptura → dictamen (Aceptar / Retener / Rechazar).
import { useEffect, useMemo, useState } from 'react'
import { X, Loader2, FileDown, PackageOpen, TriangleAlert, Trash2, Search, Boxes, PenLine, Check } from 'lucide-react'
import { toast } from 'sonner'
import { useNavigate } from 'react-router'
import { HoraInput24 } from '@/app/components/HoraInput24'
import { BottomSheet } from '@/app/components/BottomSheet'
import { ModuloHeader } from '@/app/components/ModuloHeader'
import { Fab } from '@/app/components/Fab'
import { Boton } from '@/app/components/ui-mady/Boton'
import { Etiqueta, type TonoEtiqueta } from '@/app/components/ui-mady/Etiqueta'
import { Panel } from '@/app/components/ui-mady/Panel'
import { ListaTarjetas } from '@/app/components/ui-mady/ListaTarjetas'
import { TarjetaRegistro } from '@/app/components/ui-mady/TarjetaRegistro'
import { TituloSeccion } from '@/app/components/ui-mady/TituloSeccion'
import { EstadoVacio } from '@/app/components/ui-mady/EstadoVacio'
import { ListaSkeleton } from '@/app/components/ListaSkeleton'
import { useAuthContext } from '@/context/AuthContext'
import { useModulosContext } from '@/context/ModulosContext'
import { useRanchos } from '@/hooks/useRanchos'
import { codigoFormato } from '@/lib/codigoFormato'
import { hoyMX } from '@/lib/fecha'
import { fechaCorta } from '@/lib/formato'
import {
  useM82Catalogo, useM82Entregas, crearEntregaM82, altaRapidaItemM82, completarItemM82, cargarDictamenDiaM82, guardarDictamenDiaM82, borrarDictamenDiaM82, type M82DictamenDia, dictaminarEntregaM82, aceptarConRechazosM82, rechazarEntregaM82, borrarEntregaM82, mensajeErrorM82,
  cargarProductorFrutaM82, cargarProductoresM82, type M82ProductorFruta,
  cargarHojasM82, firmarHojaM82, autoArmarM82, cargarFirmantesM82, designarFirmanteM82,
  conteoCambiado, confirmarCoincidenciasM82, cargarHistorialConteoM82, type M82ConteoHistorial,
  type M82Entrega, type M82Estado, type M82Item, type M82Hoja, type M82RolHoja, type M82AutoGrupo, type M82Firmante,
} from '@/hooks/useM82Recepcion'
import { generarRecepcionPorItemPDF, generarRecepcionPorItemConsolidadoPDF } from '@/lib/pdf/m82/generarRecepcionPorItemPDF'
import { BotonExportarConsolidado } from '@/app/components/BotonExportarConsolidado'
import { ConsolidadoRangoSheet } from '@/app/components/ConsolidadoRangoSheet'

const fieldCls = 'w-full h-10 rounded-[0.625rem] border border-border-control bg-input-background px-3 text-sm'

/** Empresa dueña de la fruta: por ahora siempre DRISCOLL (precargada; se puede cambiar si llega otra). */
const EMPRESA_DEFECTO = 'DRISCOLL'
const normEmpresa = (v: string) => v.trim().replace(/\s+/g, ' ').toUpperCase()
function horaAhora(): string {
  return new Date().toLocaleTimeString('en-GB', { timeZone: 'America/Mexico_City', hour: '2-digit', minute: '2-digit', hour12: false })
}
function avisarM82(e: any, irAPerfil: () => void) {
  const m = mensajeErrorM82(e)
  if (m.codigo === 'FIRMA_REQUERIDA') {
    toast.warning(m.texto, { duration: 9000, action: { label: 'Ir a mi perfil', onClick: irAPerfil } })
    return
  }
  if (m.tipo === 'warning') toast.warning(m.texto, { duration: 7000 }); else toast.error(m.texto, { duration: 7000 })
}

const ROL_TXT: Record<M82RolHoja, string> = { REALIZA: 'Realiza', REVISA: 'Revisa (encargado de turno)', VERIFICA: 'Verifica (responsable de inocuidad)' }
const ROLES: M82RolHoja[] = ['REALIZA', 'REVISA', 'VERIFICA']

const ESTADO_UI: Record<M82Estado, { texto: string; tono: TonoEtiqueta }> = {
  PRECAPTURA: { texto: 'Precaptura', tono: 'pendiente' },
  ACEPTADA: { texto: 'Aceptada', tono: 'menta' },
  RETENIDA: { texto: 'Retenida', tono: 'neutral' },
  RECHAZADA: { texto: 'Rechazada', tono: 'error' },
}

interface LineaForm { codigo: string; cajas: string }

/** Un ítem dado de alta al capturar: el encargado o el administrador le pone presentación y bloque (capacidad opcional). */
function FilaCompletar({ item, bloques, onCompletar }: {
  item: M82Item
  bloques: { clave: string; titulo: string }[]
  onCompletar: (item: M82Item, presentacion: string, bloque: string, capacidad: number | null) => Promise<void>
}) {
  const [pres, setPres] = useState(/pendiente de completar/i.test(item.presentacion) ? '' : item.presentacion)
  const [bloque, setBloque] = useState('')
  const [cap, setCap] = useState('')
  const [guardando, setGuardando] = useState(false)
  async function guardar() {
    if (!pres.trim()) { toast.warning('Escribe la presentación del ítem'); return }
    if (!bloque) { toast.warning('Elige el bloque del catálogo al que pertenece el ítem'); return }
    if (cap && Number(cap) < 1) { toast.warning('La capacidad en cajas debe ser mayor que cero'); return }
    setGuardando(true)
    try { await onCompletar(item, pres, bloque, cap ? Number(cap) : null) } finally { setGuardando(false) }
  }
  return (
    <div className="rounded-[0.625rem] border border-border p-3 space-y-2">
      <p className="text-sm font-semibold">{item.codigo} · {item.clasificacion === 'ORG' ? 'Orgánico' : 'Convencional'}</p>
      <input className={fieldCls} maxLength={150} placeholder="Presentación *" aria-label={`Presentación del ítem ${item.codigo}`} value={pres} onChange={e => setPres(e.target.value)} />
      <select className={fieldCls} aria-label={`Bloque del ítem ${item.codigo}`} value={bloque} onChange={e => setBloque(e.target.value)}>
        <option value="">Bloque *</option>
        {bloques.map(b => <option key={b.clave} value={b.clave}>{b.titulo}</option>)}
      </select>
      <input className={fieldCls} inputMode="numeric" pattern="[0-9]*" placeholder="Capacidad en cajas (opcional)" aria-label={`Capacidad en cajas del ítem ${item.codigo}`}
        value={cap} onChange={e => setCap(e.target.value.replace(/\D/g, ''))} />
      <Boton type="button" tamano="sm" onClick={guardar} cargando={guardando} className="w-full">Completar ítem</Boton>
    </div>
  )
}

const fechaHoraMX = (iso: string) => new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Mexico_City', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })

/** Historial de conteo de un renglón: cantidad previa → nueva, quién, cuándo y motivo. Solo lectura. */
function HistorialConteo({ lineaId }: { lineaId: string }) {
  const [filas, setFilas] = useState<M82ConteoHistorial[] | null>(null)
  const [fallo, setFallo] = useState(false)
  useEffect(() => {
    let vivo = true
    cargarHistorialConteoM82(lineaId).then(r => { if (vivo) setFilas(r) }).catch(() => { if (vivo) setFallo(true) })
    return () => { vivo = false }
  }, [lineaId])
  return (
    <div className="mt-1 rounded-[0.625rem] border border-border p-2 text-xs space-y-1" aria-live="polite">
      {fallo ? <p style={{ color: 'var(--agro-danger-text)' }}>No se pudo cargar el historial de conteo.</p>
        : filas === null ? <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
        : filas.length === 0 ? <p className="text-muted-foreground">Sin cambios de conteo: la cantidad es la del primer conteo.</p>
        : filas.map(h => (
          <p key={h.id}>
            <b>{h.cajas_previa ?? '—'} → {h.cajas_nueva}</b> cajas · {h.origen === 'SISTEMA' ? 'Sistema' : (h.usuario || 'Usuario')} · {fechaHoraMX(h.en)}
            {h.motivo ? <span className="text-muted-foreground"> · {h.motivo}</span> : null}
          </p>
        ))}
    </div>
  )
}

function ToggleSiX({ etiqueta, valor, onChange }: { etiqueta: string; valor: boolean | null; onChange: (v: boolean) => void }) {
  const base = 'flex-1 h-9 rounded-[0.625rem] border text-sm font-semibold'
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground font-semibold">{etiqueta}</p>
      <div className="flex gap-1">
        <button type="button" onClick={() => onChange(true)}
          className={`${base} ${valor === true ? 'bg-primary text-primary-foreground border-primary' : 'border-border-control'}`}>Si</button>
        <button type="button" onClick={() => onChange(false)}
          className={base}
          style={valor === false ? { backgroundColor: 'var(--agro-danger-fill)', color: 'var(--agro-danger-text)', borderColor: 'var(--agro-red)' } : { borderColor: 'var(--border-control)' }}>X</button>
      </div>
    </div>
  )
}

export function RecepcionPorItem() {
  const { profile, codigoClave } = useAuthContext()
  const navigate = useNavigate()
  const avisar = (e: any) => avisarM82(e, () => navigate('/perfil'))
  const [consolidadoOpen, setConsolidadoOpen] = useState(false)
  const orgId = profile?.org_id ?? null
  const esSuperAdmin = profile?.rol === 'super_admin'
  const { terminosSitio } = useModulosContext()
  const { ranchos } = useRanchos()
  const { bloques, items, loading: loadingCat, recargar: recargarCatalogo } = useM82Catalogo()
  const [fecha, setFecha] = useState(hoyMX())
  const { entregas, loading, error, refetch } = useM82Entregas(fecha)
  const esAdmin = profile?.rol === 'admin_org'
  // Una entrega retenida solo la rechaza el encargado o el administrador; el operario no ve «Rechazar» ahí.
  const puedeRechazarRetenida = esSuperAdmin || esAdmin || profile?.rol === 'asesor_tecnico'
  // Completar ítems dados de alta al capturar: encargado, administrador (y super_admin).
  const puedeCompletar = puedeRechazarRetenida
  // ── Hojas del día (una por empresa) y sus firmas al final
  const [hojas, setHojas] = useState<M82Hoja[]>([])
  const ranchosDia = useMemo(() => Array.from(new Set(entregas.map(e => e.rancho_id))).sort().join(','), [entregas])
  const firmasClave = useMemo(() => entregas.map(e => `${e.id}:${e.estado}`).join(','), [entregas])
  async function refetchHojas() {
    if (!ranchosDia) { setHojas([]); return }
    try { setHojas(await cargarHojasM82(ranchosDia.split(','), fecha)) } catch { setHojas([]) }
  }
  useEffect(() => { refetchHojas() }, [ranchosDia, firmasClave, fecha]) // eslint-disable-line react-hooks/exhaustive-deps
  const [firmando, setFirmando] = useState<string | null>(null)
  async function firmarHoja(h: M82Hoja, rol: M82RolHoja) {
    setFirmando(`${h.empresa}|${rol}`)
    try { await firmarHojaM82(h, fecha, rol); toast.success(`Hoja de ${h.empresa} firmada: ${ROL_TXT[rol]}`); await refetchHojas() }
    catch (e) { avisar(e); await refetchHojas() } finally { setFirmando(null) }
  }
  // ── Armado automático (preguardado de consolidación)
  const [armado, setArmado] = useState<{ productor: string; empresa: string; grupos: M82AutoGrupo[] } | null>(null)
  // ── Firmantes designados (administrador)
  const [firmantesOpen, setFirmantesOpen] = useState(false)
  const [firmantes, setFirmantes] = useState<M82Firmante[]>([])
  const ranchoFirmantes = ranchos[0]?.id ?? ''
  async function abrirFirmantes() {
    if (!orgId || !ranchoFirmantes) return
    setFirmantesOpen(true)
    try { setFirmantes(await cargarFirmantesM82(orgId, ranchoFirmantes)) } catch (e) { avisar(e) }
  }
  async function designar(f: M82Firmante, rol: 'REVISA' | 'VERIFICA', activo: boolean) {
    try { await designarFirmanteM82(ranchoFirmantes, f.profile_id, rol, activo); if (orgId) setFirmantes(await cargarFirmantesM82(orgId, ranchoFirmantes)) } catch (e) { avisar(e) }
  }
  const codigoFmt = codigoFormato('F-FRUS-PRO-02', codigoClave)

  const itemPorCodigo = useMemo(() => new Map(items.map(i => [i.codigo, i])), [items])
  const pendientes = useMemo(() => items.filter(i => i.pendiente_completar), [items])
  const bloquesCompletar = useMemo(() => bloques.filter(b => b.clave !== 'PENDIENTE_CATALOGO').map(b => ({ clave: b.clave, titulo: b.titulo })), [bloques])
  async function completarItem(item: M82Item, presentacion: string, bloque: string, capacidad: number | null) {
    try {
      await completarItemM82(item.id, presentacion, bloque, capacidad)
      toast.success(`Ítem ${item.codigo} completo`)
      recargarCatalogo()
    } catch (e) { avisar(e) }
  }
  const bloquePorId = useMemo(() => new Map(bloques.map(b => [b.id, b])), [bloques])
  const tituloBloque = (i?: M82Item) => (i ? bloquePorId.get(i.bloque_id)?.titulo ?? '' : '')

  // ── Dictamen del día (qué ítems y cuántas cajas se envían hoy): solo encargado y administrador; el operario no lo ve
  const puedeDictamenDia = puedeCompletar
  const [ranchoDia, setRanchoDia] = useState('')
  const [dictDia, setDictDia] = useState<M82DictamenDia | null>(null)
  const [ddItems, setDdItems] = useState<LineaForm[]>([])
  const [ddNota, setDdNota] = useState('')
  const [ddGuardando, setDdGuardando] = useState(false)
  useEffect(() => { if (!ranchoDia && ranchos.length > 0) setRanchoDia(ranchos[0].id) }, [ranchos, ranchoDia])
  async function refetchDictDia() {
    if (!puedeDictamenDia || !ranchoDia) { setDictDia(null); return }
    try { setDictDia(await cargarDictamenDiaM82(ranchoDia, fecha)) } catch { setDictDia(null) }
  }
  useEffect(() => { refetchDictDia() }, [puedeDictamenDia, ranchoDia, fecha]) // eslint-disable-line react-hooks/exhaustive-deps
  function abrirDictDia() {
    setDdItems((dictDia?.items ?? []).map(x => ({ codigo: x.codigo, cajas: String(x.cajas) })))
    setDdNota(dictDia?.nota ?? '')
    setSheet('dictamenDia')
  }
  async function guardarDictDia() {
    if (!ranchoDia) { toast.error(`Selecciona ${terminosSitio.genero === 'f' ? 'una' : 'un'} ${terminosSitio.singular}`); return }
    if (ddItems.length === 0) { toast.warning('Captura al menos un ítem con sus cajas'); return }
    const malas = ddItems.filter(l => !/^\d+$/.test(l.cajas) || Number(l.cajas) < 1)
    if (malas.length) { toast.warning(`Indica las cajas del ítem ${malas[0].codigo} (entero mayor que cero)`); return }
    setDdGuardando(true)
    try {
      const r = await guardarDictamenDiaM82(ranchoDia, fecha, ddItems.map(l => ({ codigo: l.codigo, cajas: Number(l.cajas) })), ddNota)
      toast.success(`Dictamen del día guardado: ${r.items} ítem(s), ${r.cajas} cajas`)
      setSheet(null); await refetchDictDia()
    } catch (e) { avisar(e) } finally { setDdGuardando(false) }
  }
  async function borrarDictDia() {
    if (!window.confirm('¿Borrar el dictamen del día?')) return
    setDdGuardando(true)
    try { await borrarDictamenDiaM82(ranchoDia, fecha); toast.success('Dictamen del día borrado'); setSheet(null); await refetchDictDia() }
    catch (e) { avisar(e) } finally { setDdGuardando(false) }
  }

  // ── Nueva entrega
  const [sheet, setSheet] = useState<null | 'nueva' | 'dictamen' | 'completar' | 'dictamenDia'>(null)
  const [guardando, setGuardando] = useState(false)
  const [ranchoId, setRanchoId] = useState('')
  const [hora, setHora] = useState(horaAhora())
  const [empresa, setEmpresa] = useState('')
  const [cambiarEmpresa, setCambiarEmpresa] = useState(false)
  const [productor, setProductor] = useState('')
  // Limpieza del vehículo: primer paso de la entrega; sin los tres no se capturan ítems.
  const [nBe, setNBe] = useState<boolean | null>(null)
  const [nLim, setNLim] = useState<boolean | null>(null)
  const [nLp, setNLp] = useState<boolean | null>(null)
  const vehiculoListo = nBe !== null && nLim !== null && nLp !== null
  const [lineas, setLineas] = useState<LineaForm[]>([])
  const [busqueda, setBusqueda] = useState('')
  const [filtroBloque, setFiltroBloque] = useState<string>('')

  useEffect(() => { if (ranchos.length === 1) setRanchoId(ranchos[0].id) }, [ranchos])

  function abrirNueva() {
    setHora(horaAhora()); setEmpresa(EMPRESA_DEFECTO); setCambiarEmpresa(false); setAltaChip(null); setAltaClas(''); setAltaPres(''); setProductor(''); setNBe(null); setNLim(null); setNLp(null); setLineas([]); setBusqueda(''); setFiltroBloque('')
    if (ranchos.length === 1) setRanchoId(ranchos[0].id)
    setSheet('nueva')
  }

  const sugerencias = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return items.filter(i =>
      (!filtroBloque || i.bloque_id === filtroBloque)
      && (!q || i.codigo.startsWith(q) || i.presentacion.toLowerCase().includes(q)))
  }, [items, busqueda, filtroBloque])

  // Fruta que ha entregado el productor (RPC: historial + sugerencias). Es solo ayuda para elegir rápido: un código nuevo se acepta normal.
  const [productores, setProductores] = useState<string[]>([])
  const [fruta, setFruta] = useState<M82ProductorFruta[]>([])
  useEffect(() => {
    if (sheet !== 'nueva' || !orgId) return
    cargarProductoresM82(orgId).then(setProductores).catch(() => setProductores([]))
  }, [sheet, orgId])
  useEffect(() => {
    const cod = productor.trim()
    if (sheet !== 'nueva' || !cod) { setFruta([]); return }
    let vivo = true
    const t = setTimeout(() => {
      cargarProductorFrutaM82(cod).then(r => { if (vivo) setFruta(r) }).catch(() => { if (vivo) setFruta([]) })
    }, 300)
    return () => { vivo = false; clearTimeout(t) }
  }, [productor, sheet])

  // ── Ítem sin catálogo: alta rápida al capturar (paso explícito, para que un error de dedo no se vuelva ítem)
  const [altaChip, setAltaChip] = useState<string | null>(null)   // código elegido desde la fruta del productor
  const [altaClas, setAltaClas] = useState<'ORG' | 'CONV' | ''>('')
  const [altaPres, setAltaPres] = useState('')
  const [altaCargando, setAltaCargando] = useState(false)
  const qBusqueda = busqueda.trim()
  const codigoAlta = altaChip ?? (/^\d{3}$/.test(qBusqueda) && !itemPorCodigo.has(qBusqueda) ? qBusqueda : null)
  function cancelarAlta() { setAltaChip(null); setAltaClas(''); setAltaPres(''); setBusqueda('') }
  async function darDeAlta() {
    if (!codigoAlta) return
    if (!altaClas) { toast.warning('Indica si el ítem es orgánico (ORG) o convencional (CONV)'); return }
    setAltaCargando(true)
    try {
      const r = await altaRapidaItemM82(codigoAlta, altaClas, altaPres)
      recargarCatalogo()
      toast.success(r.creado ? `Ítem ${r.codigo} dado de alta; queda pendiente de completar` : `El ítem ${r.codigo} ya estaba en el catálogo`)
      setLineas(ls => ls.some(l => l.codigo === r.codigo) ? ls : [...ls, { codigo: r.codigo, cajas: '' }])
      cancelarAlta()
    } catch (e) { avisar(e) } finally { setAltaCargando(false) }
  }

  function agregarItem(codigo: string) {
    setLineas(ls => ls.some(l => l.codigo === codigo) ? ls : [...ls, { codigo, cajas: '' }])
    setBusqueda('')
  }

  async function guardarNueva() {
    if (!orgId) return
    if (!ranchoId) { toast.error(`Selecciona ${terminosSitio.genero === 'f' ? 'una' : 'un'} ${terminosSitio.singular}`); return }
    if (!empresa.trim()) { toast.error('Indica la empresa dueña de la fruta'); return }
    if (nBe === null || nLim === null || nLp === null) { toast.warning('Marca BE, L y LP del vehículo antes de capturar la fruta'); return }
    if (!productor.trim()) { toast.error('Indica el código del productor'); return }
    if (!/^\d{2}:\d{2}$/.test(hora)) { toast.error('Indica la hora'); return }
    if (lineas.length === 0) { toast.error('Agrega al menos un ítem'); return }
    const malas = lineas.filter(l => !/^\d+$/.test(l.cajas) || Number(l.cajas) <= 0)
    if (malas.length) { toast.error(`Indica las cajas del ítem ${malas[0].codigo}`); return }
    setGuardando(true)
    try {
      await crearEntregaM82({
        orgId, rancho_id: ranchoId, fecha: hoyMX(), hora, empresa: normEmpresa(empresa), codigo_productor: productor, limp_be: nBe, limp_l: nLim, limp_lp: nLp,
        lineas: lineas.map(l => ({ codigo: l.codigo, cajas: Number(l.cajas) })),
      })
      toast.success('Precaptura guardada')
      setSheet(null)
      if (fecha !== hoyMX()) setFecha(hoyMX()); else await refetch()
    } catch (e) { avisar(e) } finally { setGuardando(false) }
  }

  // ── Dictamen
  const [sel, setSel] = useState<M82Entrega | null>(null)
  const [cajasConf, setCajasConf] = useState<Record<string, string>>({})
  const [be, setBe] = useState<boolean | null>(null)
  const [lim, setLim] = useState<boolean | null>(null)
  const [lp, setLp] = useState<boolean | null>(null)
  const [pase, setPase] = useState(false)
  const [obs, setObs] = useState('')
  const [rech, setRech] = useState<Record<string, { motivo: string; disposicion: string; cajas: string }>>({})  // linea_id → rechazo (cajas empieza vacío y es obligatorio)
  const [dispTotal, setDispTotal] = useState('Devolución al productor')
  // Conteo ya capturado: cambiarlo pide motivo (R03). Historial abierto por renglón.
  const [motivosConteo, setMotivosConteo] = useState<Record<string, string>>({})
  const [histAbierto, setHistAbierto] = useState<string[]>([])
  const alternarHistorial = (id: string) => setHistAbierto(x => x.includes(id) ? x.filter(y => y !== id) : [...x, id])
  // Tras guardar conteos sueltos, el renglón abierto toma los datos nuevos de la lista recargada.
  useEffect(() => { setSel(s => (s ? entregas.find(x => x.id === s.id) ?? s : s)) }, [entregas])

  function abrirDictamen(e: M82Entrega) {
    setSel(e)
    setMotivosConteo({}); setHistAbierto([])
    setCajasConf(Object.fromEntries(e.lineas.map(l => [l.id, String(l.cajas_confirmadas ?? l.cajas_declaradas)])))
    setBe(e.limp_be); setLim(e.limp_l); setLp(e.limp_lp); setPase(e.pase_anden); setObs(e.observaciones ?? ''); setRech({}); setDispTotal('Devolución al productor')
    setSheet('dictamen')
  }

  /** Renglones sin conteo cuya cantidad escrita es la declarada: son los que «Confirmar coincidencias» deja contados de una vez. */
  const coincidentes = sel ? sel.lineas.filter(l => l.cajas_confirmadas == null && cajasConf[l.id] === String(l.cajas_declaradas)) : []
  async function confirmarCoincidencias() {
    if (!sel || coincidentes.length === 0) return
    setGuardando(true)
    try {
      const r = await confirmarCoincidenciasM82(sel.id, coincidentes.map(l => l.id))
      toast.success(`${r.confirmados} renglón(es) confirmados con su cantidad declarada${r.sin_conteo > 0 ? ` · faltan ${r.sin_conteo} por contar` : ''}`)
      await refetch()
    } catch (e) { avisar(e); await refetch() } finally { setGuardando(false) }
  }

  async function dictaminar(estado: 'ACEPTADA' | 'RETENIDA' | 'RECHAZADA') {
    if (!sel) return
    if (estado === 'RECHAZADA' && !obs.trim()) { toast.warning('Escribe el motivo del rechazo en observaciones'); return }
    if (estado === 'RECHAZADA' && dispTotal.trim().length < 3) { toast.warning('Indica la disposición (devolución u otra) de la fruta rechazada'); return }
    const cajas: Record<string, number> = {}
    for (const l of sel.lineas) {
      const v = cajasConf[l.id] ?? ''
      if (!/^\d+$/.test(v)) { toast.error(`Indica las cajas físicas del ítem ${l.codigo}`); return }
      cajas[l.id] = Number(v)
      if (conteoCambiado(l, cajas[l.id]) && (motivosConteo[l.id] ?? '').trim().length < 3) {
        toast.error(`Escribe el motivo del cambio de conteo del ítem ${l.codigo} (ya tenía ${l.cajas_confirmadas} cajas)`); return
      }
    }
    const rechIds = Object.keys(rech)
    const cajasRech: Record<string, number> = {}
    if (estado === 'ACEPTADA' && rechIds.length > 0) {
      for (const id of rechIds) {
        const l = sel.lineas.find(x => x.id === id)
        const fis = cajas[id] ?? 0
        const n = rech[id].cajas === '' ? NaN : Number(rech[id].cajas)
        if (!Number.isInteger(n) || n < 1 || n > fis) { toast.error(`Las cajas rechazadas de ${l?.codigo ?? 'el ítem'} deben ser un entero entre 1 y ${fis}`); return }
        cajasRech[id] = n
        if (rech[id].motivo.trim().length < 3) { toast.error(`Escribe el motivo del rechazo de ${l?.codigo ?? 'el ítem'}`); return }
        if (rech[id].disposicion.trim().length < 3) { toast.error(`Indica la disposición de ${l?.codigo ?? 'el ítem'}`); return }
      }
      const aceptadas = sel.lineas.reduce((a, l) => a + (cajas[l.id] ?? 0) - (cajasRech[l.id] ?? 0), 0)
      if (aceptadas <= 0) { toast.warning('Si se rechaza toda la fruta, usa «Rechazar» para toda la entrega'); return }
    }
    setGuardando(true)
    try {
      if (estado === 'ACEPTADA' && rechIds.length > 0) {
        const r = await aceptarConRechazosM82(sel, { estado, cajas, limp_be: be, limp_l: lim, limp_lp: lp, pase_anden: pase, observaciones: obs, motivos: motivosConteo },
          rechIds.map(id => ({ linea_id: id, cajas: cajasRech[id], motivo: rech[id].motivo.trim(), disposicion: rech[id].disposicion.trim() })))
        toast.success(`Entrega aceptada: ${r?.cajas_rechazadas ?? '—'} caja(s) rechazadas quedan retenidas; falta validar y decidir en Producto No Conforme`, { duration: 9000 })
        setSheet(null)
        try { const g = await autoArmarM82(sel.id); if (g.length) setArmado({ productor: sel.codigo_productor, empresa: sel.empresa, grupos: g }) } catch { /* el armado se puede hacer después */ }
        await refetch()
        return
      }
      const dictamen = { estado, cajas, limp_be: be, limp_l: lim, limp_lp: lp, pase_anden: pase, observaciones: obs, motivos: motivosConteo }
      let previas = 0
      let rechazo: Awaited<ReturnType<typeof rechazarEntregaM82>> | null = null
      if (estado === 'RECHAZADA') { rechazo = await rechazarEntregaM82(sel, dictamen, obs, dispTotal); previas = Number(rechazo?.papeletas_previas ?? 0) }
      else await dictaminarEntregaM82(sel, dictamen)
      // El rechazo total no cierra la entrega: queda retenida hasta que el encargado valide y el administrador decida.
      if (rechazo?.estado === 'RETENIDA') {
        const n = Number(rechazo.por_validar ?? 0)
        toast.success(n > 0 ? `Entrega retenida: falta validar ${n} papeleta(s) y que el administrador decida` : 'Entrega retenida: falta que el administrador decida', { duration: 9000 })
      } else toast.success(estado === 'ACEPTADA' ? 'Entrega aceptada' : estado === 'RETENIDA' ? 'Entrega retenida'
        : previas > 0 ? `Entrega rechazada. ${previas} ${previas === 1 ? 'papeleta que ya estaba retenida quedó rechazada' : 'papeletas que ya estaban retenidas quedaron rechazadas'} en Producto No Conforme.` : 'Entrega rechazada')
      setSheet(null)
      if (estado === 'ACEPTADA') {
        try { const g = await autoArmarM82(sel.id); if (g.length) setArmado({ productor: sel.codigo_productor, empresa: sel.empresa, grupos: g }) }
        catch (e) { const m = mensajeErrorM82(e); toast.warning(`La entrega quedó aceptada, pero no se armaron las tarimas: ${m.texto}. Ármalas en Tarimas y Consolidación.`, { duration: 9000 }) }
      }
      await refetch()
    } catch (e) { avisar(e); await refetch() } finally { setGuardando(false) }
  }

  async function borrar(e: M82Entrega) {
    if (!window.confirm(`¿Borrar la precaptura de las ${e.hora} (${e.codigo_productor})?`)) return
    try { await borrarEntregaM82(e.id); toast.success('Precaptura borrada'); await refetch() } catch (err) { avisar(err) }
  }

  // ── PDF del día
  const [pdfCargando, setPdfCargando] = useState(false)
  async function pdfDia() {
    if (!orgId) return
    setPdfCargando(true)
    try {
      const n = await generarRecepcionPorItemPDF(orgId, fecha, codigoClave)
      if (n === 0) toast.info('No hay entregas aceptadas en esta fecha')
    } catch (e: any) { toast.error(e?.message ?? 'Error al generar PDF') } finally { setPdfCargando(false) }
  }

  // ── Totales del día (aceptadas) por bloque
  const totales = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of entregas) if (e.estado === 'ACEPTADA') for (const l of e.lineas) {
      const k = l.bloque_clave ?? ''
      m.set(k, (m.get(k) ?? 0) + (l.cajas_confirmadas ?? 0))
    }
    return bloques.map(b => ({ titulo: b.titulo, total: m.get(b.clave) ?? 0 })).filter(x => x.total > 0)
  }, [entregas, bloques])
  const totalRechazadas = useMemo(() => entregas.reduce((a, e) => a + e.lineas.reduce((b, l) => b + l.cajas_rechazadas, 0), 0), [entregas])
  const totalPorDecidir = useMemo(() => entregas.reduce((a, e) => a + e.lineas.reduce((b, l) => b + l.cajas_por_decidir, 0), 0), [entregas])

  return (
    <div className="flex flex-col min-h-full bg-background pb-safe-nav">
      <ModuloHeader
        tituloFallback="Recepción Diaria de Fruta por Ítem"
        subtitulo={`${codigoFmt} · Por evento`}
        acciones={
          <>
            <button onClick={pdfDia} disabled={pdfCargando}
              className="hidden min-[1224px]:flex items-center gap-2 h-9 px-3 rounded-[0.625rem] border border-border text-sm disabled:opacity-50">
              {pdfCargando ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" style={{ color: 'var(--primary)' }} />}
              PDF del día
            </button>
            <BotonExportarConsolidado variante="encabezado" onClick={() => setConsolidadoOpen(true)} />
          </>
        }
      />

      <div className="px-4 pt-3 min-[1224px]:hidden"><BotonExportarConsolidado onClick={() => setConsolidadoOpen(true)} /></div>

      <div className="p-4 flex flex-col gap-3 min-[1224px]:grid min-[1224px]:grid-cols-[minmax(0,1fr)_26rem] min-[1224px]:items-start min-[1224px]:gap-x-4">
        <div className="contents min-[1224px]:flex min-[1224px]:min-w-0 min-[1224px]:flex-col min-[1224px]:gap-3">
        <div className="order-1 flex gap-2 items-end">
          <div className="flex-1 space-y-1 min-[1224px]:flex-none min-[1224px]:w-56">
            <label className="text-xs text-muted-foreground font-semibold">Fecha</label>
            <input type="date" className={fieldCls} value={fecha} max={hoyMX()} onChange={e => e.target.value && setFecha(e.target.value)} />
          </div>
          <button onClick={pdfDia} disabled={pdfCargando}
            className="h-10 px-3 rounded-[0.625rem] border border-border flex items-center gap-2 text-sm disabled:opacity-50 min-[1224px]:hidden">
            {pdfCargando ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" style={{ color: 'var(--primary)' }} />}
            PDF del día
          </button>
          {puedeCompletar && pendientes.length > 0 && (
            <button onClick={() => setSheet('completar')}
              className="h-10 px-3 rounded-[0.625rem] border border-border flex items-center gap-2 text-sm">
              <TriangleAlert className="w-4 h-4" style={{ color: 'var(--agro-danger-text)' }} />
              Ítems por completar ({pendientes.length})
            </button>
          )}
        </div>

        {puedeDictamenDia && (
          <div className="order-1 rounded-[0.625rem] border border-border bg-card p-3 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold">Dictamen del día</p>
              <p className="text-xs text-muted-foreground">
                {dictDia ? `${dictDia.items.length} ítem(s) · ${dictDia.items.reduce((a, x) => a + x.cajas, 0)} cajas por enviar${dictDia.nota ? ` · ${dictDia.nota}` : ''}` : 'Sin capturar para esta fecha'}
              </p>
            </div>
            <Boton type="button" tamano="sm" variante="secundario" onClick={abrirDictDia}>{dictDia ? 'Editar' : 'Capturar'}</Boton>
          </div>
        )}

        {(totales.length > 0 || totalRechazadas > 0 || totalPorDecidir > 0) && (
          <div className="order-1 rounded-[0.625rem] border border-border bg-card p-3 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="hidden text-xs text-muted-foreground min-[1224px]:inline">Recibido hoy</span>
            {totales.map(t => (
              <span key={t.titulo} className="text-xs"><span className="text-muted-foreground">{t.titulo}:</span> <b>{t.total}</b> cajas aceptadas</span>
            ))}
            {totalRechazadas > 0 && <span className="text-xs"><span className="text-muted-foreground">Rechazadas:</span> <b style={{ color: 'var(--agro-danger-text)' }}>{totalRechazadas}</b> cajas</span>}
            {totalPorDecidir > 0 && <span className="text-xs"><span className="text-muted-foreground">Rechazo por decidir:</span> <b>{totalPorDecidir}</b> cajas</span>}
            <span className="hidden text-xs text-muted-foreground min-[1224px]:inline">{entregas.length} entrega{entregas.length !== 1 ? 's' : ''}</span>
          </div>
        )}

        {error && (
          <div className="order-1 flex items-start gap-2 rounded-xl p-3" style={{ backgroundColor: 'var(--agro-danger-fill)', border: '1px solid var(--agro-red)' }}>
            <TriangleAlert className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: 'var(--agro-danger-text)' }} />
            <p className="text-xs" style={{ color: 'var(--agro-danger-text)' }}>Error al cargar las entregas.</p>
          </div>
        )}

        {!loadingCat && items.length === 0 && (
          <div className="order-1 rounded-xl p-3 text-xs" style={{ backgroundColor: 'var(--agro-info-fill)', color: 'var(--agro-info-text)' }}>
            Tu organización aún no tiene catálogo de ítems. Pide a M.A.D.Y. que lo cargue.
          </div>
        )}

        {loading ? <div className="order-3"><ListaSkeleton rejilla /></div> : entregas.length === 0 ? (
          <div className="order-3"><EstadoVacio icono={PackageOpen} titulo="Sin entregas en esta fecha" ayuda="Captura la primera con el botón +" /></div>
        ) : (
          <div className="order-3">
            <TituloSeccion className="hidden min-[1224px]:block">Entregas del día</TituloSeccion>
          <ListaTarjetas>
            {entregas.map(e => {
              const ui = ESTADO_UI[e.estado]
              const total = e.lineas.reduce((a, l) => a + (e.estado === 'ACEPTADA' ? (l.cajas_confirmadas ?? 0) : l.cajas_declaradas), 0)
              const rechazadas = e.lineas.reduce((a, l) => a + l.cajas_rechazadas, 0)
              const porDecidir = e.lineas.reduce((a, l) => a + l.cajas_por_decidir, 0)
              return (
                <TarjetaRegistro
                  key={e.id}
                  sinFirmas
                  meta={[
                    <span className="hidden @min-[972px]/lista:inline">{e.empresa}</span>,
                    <span className="hidden @min-[972px]/lista:inline">{e.rancho_nombre}</span>,
                    <span className="hidden @min-[972px]/lista:inline">{fechaCorta(e.fecha)}</span>,
                  ]}
                  titulo={`${e.hora} · Productor ${e.codigo_productor}`}
                  tituloTexto={`${e.hora} · Productor ${e.codigo_productor}`}
                  tituloClassName="truncate @min-[972px]/lista:whitespace-normal"
                  contenido={(
                    <>
                      <p className="text-xs text-muted-foreground truncate @min-[972px]/lista:hidden">{e.empresa} · {e.rancho_nombre} · {fechaCorta(e.fecha)}</p>
                      <div className="mt-1.5 hidden flex-wrap items-center gap-2 @min-[972px]/lista:flex">
                        <Etiqueta tono={ui.tono}>{ui.texto}</Etiqueta>
                        <Etiqueta tono="neutral">{total} cajas{e.estado === 'ACEPTADA' ? ' aceptadas' : ''}</Etiqueta>
                        {rechazadas > 0 && <Etiqueta tono="error">{rechazadas} rechazadas</Etiqueta>}
                        {porDecidir > 0 && <Etiqueta tono="pendiente">{porDecidir} rechazo por decidir</Etiqueta>}
                        {e.pase_anden && <Etiqueta tono="neutral">Pase de andén</Etiqueta>}
                      </div>
                    </>
                  )}
                  acciones={<Etiqueta tono={ui.tono} className="@min-[972px]/lista:hidden">{ui.texto}</Etiqueta>}
                >
                  <div className="mt-2 space-y-2">
                    <ul className="space-y-0.5">
                      {e.lineas.map(l => {
                        const it = itemPorCodigo.get(l.codigo)
                        return (
                          <li key={l.id} className="text-xs">
                           <div className="flex justify-between gap-2">
                            <span className="truncate"><b>{l.codigo}</b> · {it?.presentacion ?? ''} <span className="text-muted-foreground">· {tituloBloque(it)} · {l.clasificacion === 'ORG' ? 'Org' : 'Conv'}</span></span>
                            <span className="flex-shrink-0 font-semibold">{l.cajas_confirmadas ?? l.cajas_declaradas}{l.cajas_confirmadas != null && l.cajas_confirmadas !== l.cajas_declaradas ? ` (decl. ${l.cajas_declaradas})` : ''}{l.cajas_rechazadas > 0 && <span className="font-normal" style={{ color: 'var(--agro-danger-text)' }}> · rech. {l.cajas_rechazadas}</span>}{l.cajas_por_decidir > 0 && <span className="font-normal text-muted-foreground"> · por decidir {l.cajas_por_decidir}</span>}</span>
                           </div>
                           {l.cajas_confirmadas != null && (
                             <div>
                               <button type="button" className="underline text-muted-foreground" aria-expanded={histAbierto.includes(l.id)} onClick={() => alternarHistorial(l.id)}>
                                 {histAbierto.includes(l.id) ? 'Ocultar historial de conteo' : 'Historial de conteo'}
                               </button>
                               {histAbierto.includes(l.id) && <HistorialConteo key={`${l.id}-${l.cajas_confirmadas}`} lineaId={l.id} />}
                             </div>
                           )}
                          </li>
                        )
                      })}
                    </ul>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">{total} cajas{e.estado === 'ACEPTADA' ? ' aceptadas' : ''}{rechazadas > 0 ? ` · ${rechazadas} rechazadas` : ''}{porDecidir > 0 ? ` · ${porDecidir} rechazo por decidir` : ''}{e.pase_anden ? ' · Pase de andén' : ''}</span>
                      <div className="flex gap-2">
                        {e.estado === 'PRECAPTURA' && (
                          <button onClick={() => borrar(e)} aria-label="Borrar precaptura" className="p-2 rounded-lg border border-border">
                            <Trash2 className="w-4 h-4 text-muted-foreground" />
                          </button>
                        )}
                        {(e.estado === 'PRECAPTURA' || e.estado === 'RETENIDA' || esSuperAdmin && e.estado !== 'ACEPTADA') && (
                          <Boton type="button" tamano="sm" onClick={() => abrirDictamen(e)}>Dictamen y conteo</Boton>
                        )}
                      </div>
                    </div>
                    {e.observaciones && <p className="text-xs text-muted-foreground">Obs.: {e.observaciones}</p>}
                  </div>
                </TarjetaRegistro>
              )
            })}
          </ListaTarjetas>
          </div>
        )}
        </div>
        <div className="contents min-[1224px]:flex min-[1224px]:min-w-0 min-[1224px]:flex-col min-[1224px]:gap-3">
        {armado && (
          <Panel
            className="order-2"
            titulo="Tarimas en consolidación"
            acciones={<button type="button" aria-label="Cerrar" onClick={() => setArmado(null)}><X className="w-4 h-4 text-muted-foreground" /></button>}
          >
            <p className="mb-3 flex items-center gap-1.5 text-xs text-muted-foreground"><Boxes className="w-3.5 h-3.5" /> Entrega del productor {armado.productor} · {armado.empresa}</p>
            <div className="space-y-3">
              {armado.grupos.map(g => (
                <div key={`${g.empresa ?? ''}|${g.codigo}|${g.clasificacion}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="min-w-0 text-xs"><b>#{g.codigo}</b> {g.presentacion ?? ''} · <Etiqueta tono="neutral" className="font-normal">{g.clasificacion === 'ORG' ? 'Org' : 'Conv'}</Etiqueta></p>
                    {g.capacidad != null && <span className="flex-shrink-0 text-xs text-muted-foreground">{g.remanente} / {g.capacidad}</span>}
                  </div>
                  {g.capacidad != null && (
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (g.remanente / g.capacidad) * 100)}%` }} />
                    </div>
                  )}
                  <p className="mt-1 text-xs">
                    {g.capacidad == null
                      ? <span>capacidad pendiente de validar; {g.remanente} cajas quedan para tarima parcial autorizada</span>
                      : <>
                          {g.armadas.length > 0 ? <span style={{ color: 'var(--agro-success-text)' }}>{g.armadas.length} completa(s) de {g.capacidad} (N.{g.armadas.join(', N.')})</span> : <span>sin tarima completa aún</span>}
                          {g.remanente > 0 ? <span> · {g.remanente} cajas en consolidación, faltan {g.falta} para completar</span> : <span> · sin remanente</span>}
                        </>}
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">El saldo del mismo ítem se une en orden de llegada, entre productores y folios; el remanente se completa con las siguientes recepciones.</p>
            {armado.grupos.some(g => g.armadas.length > 0) && <p className="mt-1 text-xs text-muted-foreground">Las tarimas armadas quedan pendientes de validación física: se validan en Tarimas y Consolidación antes de moverlas.</p>}
          </Panel>
        )}

        {hojas.length > 0 && (
          <Panel
            className="order-2 space-y-3"
            titulo="Firmas del día (al cerrar la recepción)"
            acciones={esAdmin ? <button type="button" className="text-xs underline" style={{ color: 'var(--primary)' }} onClick={abrirFirmantes}>Firmantes</button> : undefined}
          >
            {hojas.map(h => {
              const deRol = (r: M82RolHoja) => h.firmas.find(f => f.rol === r)
              return (
                <div key={h.rancho_id + h.empresa} className="space-y-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{h.empresa}</p>
                    <span className="text-xs text-muted-foreground">{h.aceptadas} aceptada(s){h.pendientes ? ` · ${h.pendientes} sin dictamen` : ''}</span>
                  </div>
                  {h.pendientes > 0 && <p className="text-xs" style={{ color: 'var(--agro-info-text)' }}>Se firma cuando todas las entregas de {h.empresa} tengan dictamen.</p>}
                  {h.aceptadas > 0 && (
                    <div className="grid grid-cols-1 sm:max-[1223px]:grid-cols-3 gap-2">
                      {ROLES.map((r, i) => {
                        const f = deRol(r)
                        const previa = i === 0 ? true : !!deRol(ROLES[i - 1])?.al_dia
                        const puede = h.pendientes === 0 && previa && !(f && f.al_dia)
                        return (
                          <div key={r} className={`rounded-[0.625rem] border p-2 space-y-1 ${puede ? 'border-primary' : 'border-border'}`}>
                            <p className="text-xs font-semibold"><span className="hidden min-[1224px]:inline">{i + 1} · </span>{ROL_TXT[r]}</p>
                            {f ? (
                              <p className="text-xs flex items-center gap-1" style={{ color: f.al_dia ? 'var(--agro-success-text)' : 'var(--agro-danger-text)' }}>
                                {f.al_dia ? <Check className="w-3 h-3" /> : <TriangleAlert className="w-3 h-3" />}{f.nombre}{f.al_dia ? '' : ' · desactualizada (la hoja cambió)'}
                              </p>
                            ) : <p className="text-xs text-muted-foreground">Pendiente</p>}
                            {puede && (
                              <Boton type="button" tamano="sm" variante="secundario" className="w-full" cargando={firmando === `${h.empresa}|${r}`} onClick={() => firmarHoja(h, r)}>
                                <PenLine className="w-3 h-3" /> {f ? 'Volver a firmar' : 'Firmar'}
                              </Boton>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
            <p className="text-xs text-muted-foreground">Tres personas distintas, en orden. Si después llega o se corrige una entrega de esa empresa, la hoja se vuelve a firmar.</p>
          </Panel>
        )}

        </div>
      </div>

      <Fab onClick={abrirNueva} aria-label="Nueva entrega" disabled={items.length === 0} />

      {/* ═══ Firmantes designados ═══ */}
      <BottomSheet open={firmantesOpen} onClose={() => setFirmantesOpen(false)} height="85%">
        <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-border">
          <h2 className="text-base text-foreground font-semibold">Firmantes de la recepción</h2>
          <button aria-label="Cerrar" type="button" onClick={() => setFirmantesOpen(false)}><X className="w-5 h-5 text-muted-foreground" /></button>
        </div>
        <div className="overflow-y-auto px-4 pb-6 pt-3 space-y-3" style={{ flex: 1 }}>
          <p className="text-xs text-muted-foreground">Realiza: quien capturó o dictaminó entregas. Revisa (encargado de turno) y Verifica (responsable de inocuidad): administradores, asesores técnicos o los usuarios que marques aquí.</p>
          {firmantes.map(f => (
            <div key={f.profile_id} className="flex items-center gap-3 rounded-[0.625rem] border border-border p-2">
              <span className="text-sm flex-1 min-w-0 truncate">{f.nombre}</span>
              {f.rol_usuario === 'admin_org' || f.rol_usuario === 'asesor_tecnico' ? <span className="text-xs text-muted-foreground">Puede revisar y verificar</span> : (<>
                <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={f.revisa} onChange={e => designar(f, 'REVISA', e.target.checked)} />Revisa</label>
                <label className="text-xs flex items-center gap-1"><input type="checkbox" checked={f.verifica} onChange={e => designar(f, 'VERIFICA', e.target.checked)} />Verifica</label>
              </>)}
            </div>
          ))}
        </div>
      </BottomSheet>

      {/* ═══ Nueva entrega ═══ */}
      <BottomSheet open={sheet === 'nueva'} onClose={() => { if (!guardando) setSheet(null) }} height="85%">
        <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-border">
          <h2 className="text-base text-foreground font-semibold">Nueva entrega</h2>
          <button aria-label="Cerrar" type="button" onClick={() => { if (!guardando) setSheet(null) }}><X className="w-5 h-5 text-muted-foreground" /></button>
        </div>
        <div className="overflow-y-auto px-4 pb-6 pt-3 space-y-5" style={{ flex: 1 }}>
          <section className="space-y-2">
            <TituloSeccion>1 · Limpieza del vehículo</TituloSeccion>
            <div className="grid grid-cols-3 gap-2">
              <ToggleSiX etiqueta="BE · Buen estado" valor={nBe} onChange={setNBe} />
              <ToggleSiX etiqueta="L · Limpio" valor={nLim} onChange={setNLim} />
              <ToggleSiX etiqueta="LP · Libre de plagas" valor={nLp} onChange={setNLp} />
            </div>
            {nLp === false && <p className="text-xs" style={{ color: 'var(--agro-danger-text)' }}>Con presencia de plaga la carga no se recibe; captura la fruta solo para rechazarla.</p>}
            {!vehiculoListo && <p className="text-xs text-muted-foreground">Marca BE, L y LP para poder capturar los ítems.</p>}
          </section>

          <section className="space-y-3">
            <TituloSeccion>2 · Entrega</TituloSeccion>
            {ranchos.length !== 1 && (
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground font-semibold">{terminosSitio.singular} *</label>
                <select className={fieldCls} value={ranchoId} onChange={e => setRanchoId(e.target.value)}>
                  <option value="">Selecciona...</option>
                  {ranchos.map(r => <option key={r.id} value={r.id}>{r.nombre}</option>)}
                </select>
              </div>
            )}
            <div className="flex gap-3">
              <div className="flex-1 space-y-1">
                <label className="text-xs text-muted-foreground font-semibold">Fecha</label>
                <input type="date" className={fieldCls} value={hoyMX()} min={hoyMX()} max={hoyMX()} readOnly />
              </div>
              <div className="flex-1 space-y-1">
                <label className="text-xs text-muted-foreground font-semibold">Hora *</label>
                <HoraInput24 value={hora} onChange={setHora} ariaLabel="Hora de la entrega" />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground font-semibold">Código del productor *</label>
              <input className={fieldCls} maxLength={60} list="m82-productores" value={productor} onChange={e => setProductor(e.target.value)} placeholder="Como viene en la papeleta o etiqueta" />
              <datalist id="m82-productores">{productores.map(c => <option key={c} value={c} />)}</datalist>
              {vehiculoListo && fruta.length > 0 && (
                <div className="space-y-1 pt-1">
                  <p className="text-xs text-muted-foreground">Ha entregado antes (confirma lo que llega hoy):</p>
                  <div className="flex flex-wrap gap-1.5">
                    {fruta.map(f => {
                      const ya = lineas.some(l => l.codigo === f.codigo_item)
                      const detalle = f.entregas > 0 ? ` · ${f.entregas} entrega(s), ${f.cajas} cajas` : ''
                      return (
                        <button key={`${f.codigo_item}-${f.clasificacion}`} type="button" disabled={ya} onClick={() => { if (f.en_catalogo) agregarItem(f.codigo_item); else { setAltaChip(f.codigo_item); setAltaClas(f.clasificacion); setAltaPres(f.presentacion ?? '') } }}
                          className={`h-8 px-2.5 rounded-[0.625rem] border text-xs font-semibold disabled:opacity-40 ${ya ? 'border-primary' : 'border-border-control'}`}>
                          {ya ? 'Agregado: ' : '+ '}#{f.codigo_item} {f.presentacion ?? ''} · {f.clasificacion === 'ORG' ? 'Org' : 'Conv'}{detalle}{f.en_catalogo ? '' : ' · dar de alta'}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
            {cambiarEmpresa ? (
              <div className="space-y-1">
                <label className="text-xs text-muted-foreground font-semibold">Empresa dueña de la fruta *</label>
                <input className={fieldCls} maxLength={150} value={empresa} onChange={e => setEmpresa(e.target.value.toUpperCase())} />
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Empresa: <b className="text-foreground">{empresa}</b> · <button type="button" className="underline" onClick={() => setCambiarEmpresa(true)}>cambiar</button>
              </p>
            )}
          </section>

          <section className="space-y-3">
            <TituloSeccion>3 · Ítems y cajas</TituloSeccion>
            {!vehiculoListo ? <p className="text-xs text-muted-foreground">Primero marca la limpieza del vehículo.</p> : (<>
            {lineas.length > 0 && (
              <ul className="space-y-2">
                {lineas.map((l, idx) => {
                  const it = itemPorCodigo.get(l.codigo)
                  return (
                    <li key={l.codigo} className="flex items-center gap-2 rounded-[0.625rem] border border-border p-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold truncate">{l.codigo} · {it?.presentacion}</p>
                        <p className="text-xs text-muted-foreground">{tituloBloque(it)} · {it?.clasificacion === 'ORG' ? 'Orgánico' : 'Convencional'}</p>
                      </div>
                      <input inputMode="numeric" pattern="[0-9]*" placeholder="Cajas" aria-label={`Cajas del ítem ${l.codigo}`}
                        className="w-20 h-10 rounded-[0.625rem] border border-border-control bg-input-background px-2 text-sm text-right"
                        value={l.cajas} onChange={e => { const v = e.target.value.replace(/\D/g, ''); setLineas(ls => ls.map((x, i) => i === idx ? { ...x, cajas: v } : x)) }} />
                      <button type="button" aria-label="Quitar" onClick={() => setLineas(ls => ls.filter((_, i) => i !== idx))}><X className="w-4 h-4 text-muted-foreground" /></button>
                    </li>
                  )
                })}
              </ul>
            )}
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
              <input className={`${fieldCls} pl-9`} placeholder="Código (ej. 001) o presentación" value={busqueda} onChange={e => setBusqueda(e.target.value)} />
            </div>
            {codigoAlta && (
              <div className="rounded-[0.625rem] border border-border p-3 space-y-2" style={{ backgroundColor: 'var(--agro-info-fill)' }}>
                <p className="text-sm font-semibold" style={{ color: 'var(--agro-info-text)' }}>El ítem {codigoAlta} no está en el catálogo. ¿Dar de alta el ítem {codigoAlta}?</p>
                <div className="flex gap-2" role="group" aria-label="Clasificación del ítem">
                  {(['ORG', 'CONV'] as const).map(c => (
                    <button key={c} type="button" onClick={() => setAltaClas(c)}
                      className={`flex-1 h-9 rounded-[0.625rem] border text-sm font-semibold ${altaClas === c ? 'bg-primary text-primary-foreground border-primary' : 'border-border-control bg-card'}`}>
                      {c === 'ORG' ? 'Orgánico (ORG)' : 'Convencional (CONV)'}
                    </button>
                  ))}
                </div>
                <input className={fieldCls} maxLength={150} placeholder="Presentación (opcional)" value={altaPres} onChange={e => setAltaPres(e.target.value)} />
                <div className="flex gap-2">
                  <Boton type="button" tamano="sm" onClick={darDeAlta} cargando={altaCargando} className="flex-1">Dar de alta y agregar</Boton>
                  <Boton type="button" tamano="sm" variante="secundario" onClick={cancelarAlta} disabled={altaCargando}>Cancelar</Boton>
                </div>
                <p className="text-xs text-muted-foreground">Queda pendiente de completar por el encargado o el administrador; mientras tanto se captura normal.</p>
              </div>
            )}
            <div className="flex gap-1 flex-wrap">
              <button type="button" onClick={() => setFiltroBloque('')}
                className={`text-xs px-2 py-1 rounded-full border ${!filtroBloque ? 'bg-primary text-primary-foreground border-primary' : 'border-border'}`}>Todos</button>
              {bloques.map(b => (
                <button key={b.id} type="button" onClick={() => setFiltroBloque(b.id)}
                  className={`text-xs px-2 py-1 rounded-full border ${filtroBloque === b.id ? 'bg-primary text-primary-foreground border-primary' : 'border-border'}`}>{b.titulo}</button>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-64 overflow-y-auto">
              {sugerencias.map(i => {
                const ya = lineas.some(l => l.codigo === i.codigo)
                return (
                  <button key={i.id} type="button" disabled={ya} onClick={() => agregarItem(i.codigo)}
                    className="text-left rounded-[0.625rem] border border-border px-3 py-2 disabled:opacity-40">
                    <span className="text-sm font-semibold">{i.codigo}</span>
                    <span className="text-sm"> · {i.presentacion}</span>
                    <span className="block text-xs text-muted-foreground">{tituloBloque(i)} · {i.clasificacion === 'ORG' ? 'Org' : 'Conv'}</span>
                  </button>
                )
              })}
              {sugerencias.length === 0 && <p className="text-xs text-muted-foreground p-2">Sin coincidencias en el catálogo.</p>}
            </div>
            </>)}
          </section>

          <Boton type="button" onClick={guardarNueva} cargando={guardando} className="w-full">Guardar precaptura</Boton>
        </div>
      </BottomSheet>

      {/* ═══ Dictamen y conteo ═══ */}
      <BottomSheet open={sheet === 'dictamen'} onClose={() => { if (!guardando) setSheet(null) }} height="85%">
        <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-border">
          <h2 className="text-base text-foreground font-semibold">Dictamen y conteo</h2>
          <button aria-label="Cerrar" type="button" onClick={() => { if (!guardando) setSheet(null) }}><X className="w-5 h-5 text-muted-foreground" /></button>
        </div>
        {sel && (
          <div className="overflow-y-auto px-4 pb-6 pt-3 space-y-5" style={{ flex: 1 }}>
            <p className="text-sm"><b>{sel.hora}</b> · Productor {sel.codigo_productor} · {sel.empresa}</p>
            <section className="space-y-2">
              <TituloSeccion>Cajas físicas por ítem</TituloSeccion>
              {sel.lineas.some(l => l.cajas_confirmadas == null) && (
                <div className="flex items-center justify-between gap-2 rounded-[0.625rem] border border-border p-2">
                  <p className="text-xs text-muted-foreground">Los renglones sin conteo que coinciden con lo declarado se cuentan de una vez; los demás los capturas tú.</p>
                  <Boton type="button" tamano="sm" variante="secundario" onClick={confirmarCoincidencias} disabled={guardando || coincidentes.length === 0} className="flex-shrink-0">
                    Confirmar coincidencias ({coincidentes.length})
                  </Boton>
                </div>
              )}
              {sel.lineas.map(l => {
                const it = itemPorCodigo.get(l.codigo)
                const r = rech[l.id]
                return (
                  <div key={l.id} className={`space-y-2 ${r ? 'rounded-[0.625rem] p-2' : ''}`} style={r ? { backgroundColor: 'var(--agro-danger-fill)' } : undefined}>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold truncate">{l.codigo} · {it?.presentacion}</p>
                        <p className="text-xs text-muted-foreground">
                          Declaradas: {l.cajas_declaradas}
                          {sel.estado === 'PRECAPTURA' && (
                            <> · <button type="button" className="underline" style={r ? undefined : { color: 'var(--agro-danger-text)' }}
                              onClick={() => setRech(x => { const n = { ...x }; if (n[l.id]) delete n[l.id]; else n[l.id] = { motivo: '', disposicion: 'Devolución al productor', cajas: '' }; return n })}>
                              {r ? 'No rechazar' : 'Rechazar este ítem'}</button></>
                          )}
                        </p>
                      </div>
                      <input inputMode="numeric" pattern="[0-9]*" aria-label={`Cajas físicas ${l.codigo}`}
                        className="w-20 h-10 rounded-[0.625rem] border border-border-control bg-input-background px-2 text-sm text-right"
                        value={cajasConf[l.id] ?? ''} onChange={e => setCajasConf(c => ({ ...c, [l.id]: e.target.value.replace(/\D/g, '') }))} />
                    </div>
                    {l.cajas_confirmadas != null && (
                      <div className="space-y-1">
                        <p className="text-xs text-muted-foreground">
                          Conteo capturado: <b>{l.cajas_confirmadas}</b> cajas. Para cambiarlo escribe el motivo; queda en el historial. · {' '}
                          <button type="button" className="underline" aria-expanded={histAbierto.includes(l.id)} onClick={() => alternarHistorial(l.id)}>
                            {histAbierto.includes(l.id) ? 'Ocultar historial' : 'Ver historial'}
                          </button>
                        </p>
                        {conteoCambiado(l, /^\d+$/.test(cajasConf[l.id] ?? '') ? Number(cajasConf[l.id]) : undefined) && (
                          <input className={fieldCls} maxLength={300} aria-label={`Motivo del cambio de conteo ${l.codigo}`} placeholder="Motivo del cambio de conteo *"
                            value={motivosConteo[l.id] ?? ''} onChange={e => setMotivosConteo(m => ({ ...m, [l.id]: e.target.value }))} />
                        )}
                        {histAbierto.includes(l.id) && <HistorialConteo key={`${l.id}-${l.cajas_confirmadas}`} lineaId={l.id} />}
                      </div>
                    )}
                    {r && (
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="text-xs font-semibold" style={{ color: 'var(--agro-danger-text)' }} htmlFor={`rech-${l.id}`}>Cajas rechazadas</label>
                          <input id={`rech-${l.id}`} inputMode="numeric" pattern="[0-9]*"
                            className="w-20 h-9 rounded-[0.625rem] border border-border-control bg-input-background px-2 text-sm text-right"
                            value={r.cajas} placeholder="0"
                            onChange={e => setRech(x => ({ ...x, [l.id]: { ...x[l.id], cajas: e.target.value.replace(/\D/g, '') } }))} />
                          <span className="text-xs text-muted-foreground">de {cajasConf[l.id] || l.cajas_declaradas} físicas · aceptadas: {r.cajas === '' ? '—' : Math.max(0, Number(cajasConf[l.id] || l.cajas_declaradas) - Number(r.cajas))}</span>
                        </div>
                        <input className={fieldCls} maxLength={1000} placeholder="Motivo del rechazo *" value={r.motivo}
                          onChange={e => setRech(x => ({ ...x, [l.id]: { ...x[l.id], motivo: e.target.value } }))} />
                        <input className={fieldCls} maxLength={500} placeholder="Disposición (devolución u otra) *" value={r.disposicion}
                          onChange={e => setRech(x => ({ ...x, [l.id]: { ...x[l.id], disposicion: e.target.value } }))} />
                      </div>
                    )}
                  </div>
                )
              })}
            </section>
            <section className="space-y-2">
              <TituloSeccion>Limpieza del vehículo</TituloSeccion>
              <div className="grid grid-cols-3 gap-2">
                <ToggleSiX etiqueta="BE · Buen estado" valor={be} onChange={setBe} />
                <ToggleSiX etiqueta="L · Limpio" valor={lim} onChange={setLim} />
                <ToggleSiX etiqueta="LP · Libre de plagas" valor={lp} onChange={setLp} />
              </div>
              {lp === false && (
                <p className="text-xs" style={{ color: 'var(--agro-danger-text)' }}>Con presencia de plaga la carga no se recibe.</p>
              )}
              <label className="flex items-center gap-2 text-sm pt-1">
                <input type="checkbox" checked={pase} onChange={e => setPase(e.target.checked)} /> Pase de andén
              </label>
            </section>
            <section className="space-y-1">
              <label className="text-xs text-muted-foreground font-semibold">Disposición si se rechaza toda la entrega</label>
              <input className={fieldCls} maxLength={500} value={dispTotal} onChange={e => setDispTotal(e.target.value)} placeholder="Devolución u otra *" />
            </section>
            <section className="space-y-1">
              <label className="text-xs text-muted-foreground font-semibold">Observaciones</label>
              <textarea className="w-full rounded-[0.625rem] border border-border-control bg-input-background px-3 py-2 text-sm" rows={3} maxLength={2000}
                value={obs} onChange={e => setObs(e.target.value)} placeholder="Motivo de retención o rechazo, fruta de campo o preenfriada..." />
            </section>
            <div className="space-y-2">
              <Boton type="button" onClick={() => dictaminar('ACEPTADA')} cargando={guardando} className="w-full" disabled={lp === false}>
                {Object.keys(rech).length ? `Aceptar entrega y rechazar ${Object.keys(rech).length} ítem(s)` : 'Aceptar entrega'}
              </Boton>
              {Object.keys(rech).length > 0 && <p className="text-xs text-muted-foreground">Solo las cajas rechazadas generan papeleta en Producto No Conforme, donde el encargado valida y el administrador decide; el resto del ítem queda aceptado.</p>}
              <div className="flex gap-2">
                {sel.estado === 'PRECAPTURA' && (
                  <Boton type="button" variante="secundario" onClick={() => dictaminar('RETENIDA')} disabled={guardando || Object.keys(rech).length > 0} className="flex-1">Retener</Boton>
                )}
                {(sel.estado !== 'RETENIDA' || puedeRechazarRetenida) && (
                  <Boton type="button" variante="secundario" onClick={() => dictaminar('RECHAZADA')} disabled={guardando} className="flex-1">Rechazar</Boton>
                )}
              </div>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* ═══ Dictamen del día (encargado / administrador) ═══ */}
      <BottomSheet open={sheet === 'dictamenDia'} onClose={() => { if (!ddGuardando) setSheet(null) }} height="85%">
        <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-border">
          <h2 className="text-base text-foreground font-semibold">Dictamen del día · {fechaCorta(fecha)}</h2>
          <button aria-label="Cerrar" type="button" onClick={() => { if (!ddGuardando) setSheet(null) }}><X className="w-5 h-5 text-muted-foreground" /></button>
        </div>
        <div className="overflow-y-auto px-4 pb-6 pt-3 space-y-4" style={{ flex: 1 }}>
          <p className="text-xs text-muted-foreground">Qué ítems y cuántas cajas se van a enviar. Guardar de nuevo el mismo día reemplaza la lista completa.</p>
          {ranchos.length > 1 && (
            <div className="space-y-1">
              <label className="text-xs text-muted-foreground font-semibold">{terminosSitio.singular} *</label>
              <select className={fieldCls} value={ranchoDia} onChange={e => setRanchoDia(e.target.value)}>
                {ranchos.map(r => <option key={r.id} value={r.id}>{r.nombre}</option>)}
              </select>
            </div>
          )}
          {ddItems.length > 0 && (
            <ul className="space-y-2">
              {ddItems.map((l, idx) => (
                <li key={l.codigo} className="flex items-center gap-2 rounded-[0.625rem] border border-border p-2">
                  <p className="flex-1 min-w-0 text-sm font-semibold truncate">{l.codigo} · {itemPorCodigo.get(l.codigo)?.presentacion}</p>
                  <input inputMode="numeric" pattern="[0-9]*" placeholder="Cajas" aria-label={`Cajas del ítem ${l.codigo}`}
                    className="w-20 h-10 rounded-[0.625rem] border border-border-control bg-input-background px-2 text-sm text-right"
                    value={l.cajas} onChange={e => { const v = e.target.value.replace(/\D/g, ''); setDdItems(ls => ls.map((x, i) => i === idx ? { ...x, cajas: v } : x)) }} />
                  <button type="button" aria-label="Quitar" onClick={() => setDdItems(ls => ls.filter((_, i) => i !== idx))}><X className="w-4 h-4 text-muted-foreground" /></button>
                </li>
              ))}
            </ul>
          )}
          <select className={fieldCls} aria-label="Agregar ítem al dictamen" value=""
            onChange={e => { const c = e.target.value; if (c) setDdItems(ls => ls.some(l => l.codigo === c) ? ls : [...ls, { codigo: c, cajas: '' }]) }}>
            <option value="">+ Agregar ítem...</option>
            {items.filter(i => !ddItems.some(l => l.codigo === i.codigo)).map(i => (
              <option key={i.id} value={i.codigo}>{i.codigo} · {i.presentacion} · {i.clasificacion === 'ORG' ? 'Org' : 'Conv'}</option>
            ))}
          </select>
          <div className="space-y-1">
            <label className="text-xs text-muted-foreground font-semibold">Nota (opcional)</label>
            <textarea className="w-full rounded-[0.625rem] border border-border-control bg-input-background px-3 py-2 text-sm" rows={2} maxLength={1000}
              value={ddNota} onChange={e => setDdNota(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Boton type="button" onClick={guardarDictDia} cargando={ddGuardando} className="w-full">Guardar dictamen del día</Boton>
            {dictDia && <Boton type="button" variante="secundario" onClick={borrarDictDia} disabled={ddGuardando} className="w-full">Borrar dictamen del día</Boton>}
          </div>
        </div>
      </BottomSheet>

      {/* ═══ Ítems por completar (encargado / administrador) ═══ */}
      <BottomSheet open={sheet === 'completar'} onClose={() => setSheet(null)} height="85%">
        <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-border">
          <h2 className="text-base text-foreground font-semibold">Ítems por completar</h2>
          <button aria-label="Cerrar" type="button" onClick={() => setSheet(null)}><X className="w-5 h-5 text-muted-foreground" /></button>
        </div>
        <div className="overflow-y-auto px-4 pb-6 pt-3 space-y-3" style={{ flex: 1 }}>
          <p className="text-xs text-muted-foreground">Ítems dados de alta al capturar. Se usan normal mientras tanto; aquí se les pone presentación y bloque.</p>
          {pendientes.length === 0 && <p className="text-sm text-muted-foreground">No hay ítems pendientes.</p>}
          {pendientes.map(i => <FilaCompletar key={i.id} item={i} bloques={bloquesCompletar} onCompletar={completarItem} />)}
        </div>
      </BottomSheet>

      <ConsolidadoRangoSheet open={consolidadoOpen} onClose={() => setConsolidadoOpen(false)}
        ayuda="Un solo PDF con cada día que tuvo entregas aceptadas; cada día con sus hojas por empresa y sus firmas." vacio="No hay entregas aceptadas en ese periodo"
        onGenerar={(desde, hasta) => generarRecepcionPorItemConsolidadoPDF(profile?.org_id ?? '', desde, hasta, codigoClave)} />
    </div>
  )
}
