// PDF M84 — Papeleta de producto no conforme (formato PRO-07). Una hoja por papeleta. Diseño nuevo (lib/pdf/disenoNuevo).
import { Document, View, Text } from '@react-pdf/renderer'
import { PaginaEstandar, Seccion } from '@/lib/pdf/disenoNuevo/PaginaEstandar'
import { FranjaDatos } from '@/lib/pdf/disenoNuevo/Franja'
import { PdfFirmas } from '@/lib/pdf/disenoNuevo/PdfFirmas'
import { codigoFormato } from '@/lib/codigoFormato'
import { PC } from '@/lib/pdf/components/tokens'
import { fechaPdf } from '@/lib/pdf/disenoNuevo/fechas'
import { estadoPantallaM84, TEXTO_ESTADO_M84, ROL_FIRMA_M84, type M84Papeleta, type M84Firma } from '@/hooks/useM84NoConforme'
import { formatFirmaFecha, type FirmaParaPdf } from '@/hooks/useFirmasRegistro'

const TZ = 'America/Mexico_City'
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }) : '')
const dia = (iso: string | null) => (iso ? fechaPdf(new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ })) : '')

/** Firma del diseño estándar (PdfFirmas): nombre sobre la línea y rótulo debajo; sin firma digital, la línea queda para firma a mano. */
function LineaFirma({ etiqueta, nombre, firma }: { etiqueta: string; nombre: string | null; firma?: M84Firma }) {
  const f: FirmaParaPdf | null = firma?.firma_png ? {
    png: firma.firma_png, firmante: firma.nombre_firmante, fecha: formatFirmaFecha(firma.firmado_en), sello: firma.firma_sha256.slice(0, 12), estado: 'vigente',
  } : null
  return (
    <View style={{ width: 260 }}>
      <PdfFirmas signatures={[{ label: '', nombre: firma?.nombre_firmante ?? nombre ?? '', caption: etiqueta, firma: f }]} />
    </View>
  )
}
const rolDe = (f: M84Firma) => ROL_FIRMA_M84[f.rol_usuario] ?? f.rol_usuario

/** `firmas`: las de cada papeleta (valida y decide). Las papeletas anteriores al flujo de tres pasos no tienen y salen como antes. */
export function ProductoNoConformePDF({ papeletas, firmas = {}, orgNombre, codigoClave }: { papeletas: M84Papeleta[]; firmas?: Record<string, M84Firma[]>; orgNombre: string; codigoClave: string }) {
  const codigoFmt = codigoFormato('F-FRUS-PRO-07', codigoClave)
  return (
    <Document>
      {papeletas.map((p) => {
        const resultado = TEXTO_ESTADO_M84[estadoPantallaM84(p)]
        const fValida = (firmas[p.id] ?? []).find((f) => f.paso === 'VALIDA')
        const fDecide = (firmas[p.id] ?? []).find((f) => f.paso === 'DECIDE')
        const folio = p.folio != null ? String(p.folio) : dia(p.retenida_en)
        const origen = p.rechazo === 'PARCIAL' ? 'Rechazo parcial de recepción' : p.rechazo === 'TOTAL' ? 'Rechazo total de recepción'
          : p.origen === 'INGRESO' ? 'Retención al ingreso' : 'Retención posterior'
        return (
          <PaginaEstandar
            key={p.id}
            orientacion="portrait"
            trio={false}
            titulo="PRODUCTO NO CONFORME"
            subtitulo={orgNombre}
            codigoFmt={codigoFmt}
            folio={folio}
            emision={dia(p.retenida_en)}
            detalleCompacto={`${codigoFmt}  |  ${p.folio != null ? `Folio ${p.folio}  |  ` : ''}${p.empresa}  |  ${dia(p.retenida_en)}`}
            camposDatos={[
              { icono: 'codigo', etiqueta: 'Formato', valor: codigoFmt },
              ...(p.folio != null ? [{ etiqueta: 'Folio', valor: String(p.folio) }] : []),
              { etiqueta: 'Origen', valor: origen },
              { etiqueta: 'Estado', valor: resultado, colorValor: p.estado === 'RECHAZADA' ? PC.negativo : undefined },
            ]}
          >
            <Seccion titulo="RETENCIÓN">
              <FranjaDatos porRenglon={3} campos={[
                { etiqueta: 'Empresa', valor: p.empresa },
                { etiqueta: 'Hora', valor: hora(p.retenida_en) },
                { icono: 'calendario', etiqueta: 'Fecha', valor: dia(p.retenida_en) },
                { etiqueta: 'Código', valor: p.codigo },
                { etiqueta: 'Embalaje', valor: p.embalaje },
                { etiqueta: 'N° Cajas', valor: String(p.cajas) },
              ]} />
              <FranjaDatos porRenglon={1} campos={[{ etiqueta: 'Motivo de la retención', valor: p.motivo }]} />
              <LineaFirma etiqueta="Firma de quien retiene en Calidad" nombre={p.retiene_nombre} />
            </Seccion>
            {p.validada_en && (
              <View wrap={false} style={{ marginTop: 18 }}>
                <Seccion titulo="VALIDACIÓN">
                  <FranjaDatos porRenglon={3} campos={[
                    { etiqueta: 'Valida', valor: p.valida_nombre ?? ' ' },
                    { icono: 'calendario', etiqueta: 'Fecha', valor: dia(p.validada_en) },
                    { etiqueta: 'Hora', valor: hora(p.validada_en) },
                  ]} />
                  {p.valida_nota ? <FranjaDatos porRenglon={1} campos={[{ etiqueta: 'Nota', valor: p.valida_nota }]} /> : null}
                  <LineaFirma etiqueta={fValida ? `Valida · ${rolDe(fValida)}` : 'Firma de quien valida'} nombre={p.valida_nombre} firma={fValida} />
                </Seccion>
              </View>
            )}
            {/* El dictamen corto va completo en la misma hoja; uno largo se parte por su texto. */}
            <View {...((p.dictamen?.length ?? 0) + (p.disposicion?.length ?? 0) < 400 ? { wrap: false } : {})} style={{ marginTop: 18 }}>
              <Seccion titulo="DICTAMEN">
                <FranjaDatos porRenglon={3} campos={[
                  { icono: 'calendario', etiqueta: 'Fecha', valor: dia(p.dictamen_en) || ' ' },
                  { etiqueta: 'Hora', valor: hora(p.dictamen_en) || ' ' },
                  { etiqueta: 'Resultado', valor: p.estado === 'RETENIDA' ? ' ' : resultado, colorValor: p.estado === 'RECHAZADA' ? PC.negativo : undefined },
                ]} />
                <FranjaDatos porRenglon={1} campos={[
                  { etiqueta: 'Dictamen', valor: p.dictamen ?? ' ' },
                  ...(p.disposicion ? [{ etiqueta: p.estado === 'RETENIDA' ? 'Disposición propuesta en recepción' : 'Devolución o disposición', valor: p.disposicion }] : []),
                ]} />
                <LineaFirma etiqueta={fDecide ? `Decide · ${rolDe(fDecide)}` : 'Firma de quien libera en Calidad'} nombre={p.libera_nombre} firma={fDecide} />
              </Seccion>
            </View>
          </PaginaEstandar>
        )
      })}
    </Document>
  )
}
