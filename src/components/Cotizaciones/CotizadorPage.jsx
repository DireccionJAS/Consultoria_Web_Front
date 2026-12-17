import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { actualizarCotizadorConfig, getAllProcess, getCotizadorConfig } from '../../api/api.js';
import AdminSidebar from '../Admin/AdminSidebar.jsx';
import EmpresaSidebar from '../Empresa/EmpresaSidebar.jsx';
import styles from '../../styles/CotizadorPage.module.css';
import logo from '../../img/logo.png';
import firma from '../../img/firma-administrativa.png';

const currency = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const emptyTarifa = (service) => ({
  idTransact: service.idTransact,
  precioServicio: Number(service.cost ?? service.totalPayment ?? 0),
  arancel: 0,
  personasQuePagan: 0,
  gratisPorGrupo: 0,
  exentarArancelAlGratis: false,
});
const cleanNumber = (value, min = 0) => Math.max(min, Number(value) || 0);

export default function CotizadorPage({ mode = 'public' }) {
  const manage = mode === 'manage';
  const [services, setServices] = useState([]);
  const [tarifas, setTarifas] = useState([]);
  const [tarifasNoPublicadas, setTarifasNoPublicadas] = useState([]);
  const [tarifasConfiguradas, setTarifasConfiguradas] = useState(() => new Set());
  const [promociones, setPromociones] = useState([]);
  const [lines, setLines] = useState([{ id: crypto.randomUUID(), idTransact: '', personas: 1 }]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let mounted = true;
    Promise.all([getAllProcess(), getCotizadorConfig()])
      .then(([serviceResponse, configResponse]) => {
        if (!mounted) return;
        const publicServices = serviceResponse?.success && Array.isArray(serviceResponse.response?.Transacts)
          ? serviceResponse.response.Transacts.filter((service) => service.status === true)
          : [];
        const config = configResponse?.success ? configResponse.response?.config : null;
        const savedTarifas = Array.isArray(config?.tarifas) ? config.tarifas : [];
        const combined = publicServices.map((service) =>
          savedTarifas.find((tarifa) => Number(tarifa.idTransact) === Number(service.idTransact)) || emptyTarifa(service));
        const publicIds = new Set(publicServices.map((service) => Number(service.idTransact)));
        setServices(publicServices);
        setTarifas(combined);
        setTarifasNoPublicadas(savedTarifas.filter((tarifa) => !publicIds.has(Number(tarifa.idTransact))));
        setPromociones(Array.isArray(config?.promociones) ? config.promociones : []);
        const configuredIds = new Set(savedTarifas.map((tarifa) => Number(tarifa.idTransact)));
        setTarifasConfiguradas(configuredIds);
        const firstConfigured = publicServices.find((service) => configuredIds.has(Number(service.idTransact)));
        setLines([{ id: crypto.randomUUID(), idTransact: firstConfigured?.idTransact ?? (manage ? publicServices[0]?.idTransact : '') ?? '', personas: 1 }]);
        if (!serviceResponse?.success) setNotice('No se pudieron cargar los trámites publicados. Intenta recargar la página.');
        else if (manage && !configResponse?.success) setNotice('No se pudo cargar la configuración de tarifas.');
        else if (!manage && publicServices.length > 0 && !firstConfigured) setNotice('Las tarifas públicas aún se están configurando. Intenta más tarde.');
      })
      .catch(() => { if (mounted) setNotice('No se pudo conectar con el cotizador. Intenta recargar la página.'); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [manage]);

  const tariffById = useMemo(() => new Map(tarifas.map((tarifa) => [Number(tarifa.idTransact), tarifa])), [tarifas]);
  const serviceById = useMemo(() => new Map(services.map((service) => [Number(service.idTransact), service])), [services]);
  const hasConfiguredPublicTarifas = services.some((service) => tarifasConfiguradas.has(Number(service.idTransact)));

  const quote = useMemo(() => {
    const result = lines.map((line) => {
      const id = Number(line.idTransact);
      const service = serviceById.get(id);
      const tarifa = tariffById.get(id) || (service ? emptyTarifa(service) : null);
      const quantity = cleanNumber(line.personas, 1);
      const groupTotal = tarifa?.personasQuePagan > 0 && tarifa?.gratisPorGrupo > 0
        ? tarifa.personasQuePagan + tarifa.gratisPorGrupo : 0;
      const groupFree = groupTotal ? Math.floor(quantity / groupTotal) * tarifa.gratisPorGrupo : 0;
      return { line, service, tarifa, quantity, groupFree, promoFree: 0, free: groupFree };
    });
    for (const promo of promociones.filter((item) => item.activa)) {
      const triggerCount = result.filter((item) => Number(item.line.idTransact) === Number(promo.contratarIdTransact))
        .reduce((sum, item) => sum + item.quantity, 0);
      const eligibleGifts = Math.floor(triggerCount / Math.max(1, Number(promo.activarCada) || 1))
        * Math.max(1, Number(promo.cantidadGratis) || 1);
      let remaining = eligibleGifts;
      for (const gift of result.filter((item) => Number(item.line.idTransact) === Number(promo.regalarIdTransact))) {
        const applied = Math.min(remaining, Math.max(0, gift.quantity - gift.free));
        gift.promoFree += applied;
        gift.free += applied;
        remaining -= applied;
      }
    }
    return result.map((item) => {
      const servicePrice = Number(item.tarifa?.precioServicio) || 0;
      const arancelPrice = Number(item.tarifa?.arancel) || 0;
      const waived = item.tarifa?.exentarArancelAlGratis ? Math.min(item.quantity, item.free) : 0;
      return {
        ...item,
        servicePrice,
        arancelPrice,
        serviceSubtotal: servicePrice * item.quantity,
        serviceDiscount: servicePrice * Math.min(item.free, item.quantity),
        serviceTotal: servicePrice * Math.max(0, item.quantity - item.free),
        arancelPeople: Math.max(0, item.quantity - waived),
        arancelDiscount: waived * arancelPrice,
        arancelTotal: Math.max(0, item.quantity - waived) * arancelPrice,
      };
    });
  }, [lines, promociones, serviceById, tariffById]);

  const total = quote.reduce((sum, item) => sum + item.serviceTotal + item.arancelTotal, 0);
  const discount = quote.reduce((sum, item) => sum + item.serviceDiscount + item.arancelDiscount, 0);
  const setTarifa = (idTransact, field, value) => setTarifas((current) => current.map((item) =>
    Number(item.idTransact) === Number(idTransact) ? { ...item, [field]: value } : item));
  const updateLine = (id, changes) => setLines((current) => current.map((line) => line.id === id ? { ...line, ...changes } : line));
  const addLine = () => setLines((current) => [...current, { id: crypto.randomUUID(), idTransact: services[0]?.idTransact ?? '', personas: 1 }]);

  const saveConfig = async () => {
    setSaving(true);
    setNotice('');
    try {
      const response = await actualizarCotizadorConfig({ tarifas: [...tarifasNoPublicadas, ...tarifas], promociones });
      if (!response?.success) throw new Error(response?.message || 'No se pudo guardar la configuración.');
      setTarifasConfiguradas(new Set(tarifas.map((tarifa) => Number(tarifa.idTransact))));
      setNotice('Tarifas y promociones guardadas. Ya están disponibles para las cotizaciones públicas.');
    } catch (error) {
      setNotice(error.response?.data?.message || error.message || 'No se pudo guardar la configuración.');
    } finally {
      setSaving(false);
    }
  };

  const addPromotion = () => {
    if (services.length < 2) { setNotice('Publica al menos dos trámites para crear una promoción combinada.'); return; }
    setPromociones((current) => [...current, {
      id: Date.now(), contratarIdTransact: services[0].idTransact, regalarIdTransact: services[1].idTransact,
      activarCada: 1, cantidadGratis: 1, activa: true,
    }]);
  };

  const emailBody = [
    ...quote.filter((item) => item.service).flatMap((item) => [
      `${item.service.name}: ${item.quantity} × ${currency.format(item.servicePrice)}; descuento ${currency.format(item.serviceDiscount)}; subtotal ${currency.format(item.serviceTotal)}`,
      `Arancel ${item.service.name}: ${item.arancelPeople} de ${item.quantity} × ${currency.format(item.arancelPrice)} = ${currency.format(item.arancelTotal)}`,
    ]),
    `Descuentos aplicados: ${currency.format(discount)}`,
    `Total general: ${currency.format(total)}`,
    'Vigencia: 48 horas a partir de la emisión.',
  ].join('\n');

  const printQuote = () => window.print();
  const emailQuote = () => {
    const address = window.prompt('Correo electrónico del destinatario:');
    if (!address) return;
    window.location.href = `mailto:${encodeURIComponent(address)}?subject=${encodeURIComponent('Presupuesto · Consultoría JAS')}&body=${encodeURIComponent(emailBody)}`;
  };

  const Sidebar = manage ? (window.location.pathname.startsWith('/Admin')
    ? <AdminSidebar active="cotizador" /> : <EmpresaSidebar active="cotizador" />) : null;

  if (loading) return <div className={styles.loading}>Cargando cotizador…</div>;

  return (
    <div className={`${styles.page} ${manage ? styles.panelLayout : ''}`}>
      {Sidebar}
      <main className={styles.main}>
        {manage ? <div className={styles.titleBlock}><h1>Cotizador de trámites</h1><p>Prueba con tarifas de ejemplo. En el panel puedes registrar trámites y ajustar precios, aranceles y promociones.</p></div> : (
          <header className={styles.publicHeader}>
            <Link to="/" className={styles.logoLink}><img src={logo} alt="Consultoría JAS" /></Link>
            <nav><Link to="/">Inicio</Link><Link to="/Servicios">Servicios</Link><strong>Calcular tarifa</strong></nav>
          </header>
        )}

        {notice && <p className={styles.notice} role="status">{notice}</p>}

        {manage ? (
          <>
            {(manage || hasConfiguredPublicTarifas) && <div className={styles.quoteLayout}>
              <section className={styles.card}>
                <h2>Servicios incluidos</h2>
                {lines.map((line, index) => {
                  const service = serviceById.get(Number(line.idTransact));
                  const tarifa = service ? (tariffById.get(Number(service.idTransact)) || emptyTarifa(service)) : null;
                  return <div className={styles.quoteLine} key={line.id}>
                    <div className={styles.lineHeading}><strong>Servicio {index + 1}</strong>{lines.length > 1 && <button type="button" className={styles.remove} onClick={() => setLines((all) => all.filter((item) => item.id !== line.id))}>Quitar</button>}</div>
                    <div className={styles.lineFields}>
                      <label>Trámite<select value={line.idTransact} onChange={(event) => updateLine(line.id, { idTransact: Number(event.target.value) })}><option value="">Selecciona un trámite</option>{services.map((item) => <option key={item.idTransact} value={item.idTransact} disabled={!manage && !tarifasConfiguradas.has(Number(item.idTransact))}>{item.name}{!manage && !tarifasConfiguradas.has(Number(item.idTransact)) ? ' · tarifa pendiente' : ''}</option>)}</select></label>
                      <label>Personas<input type="number" min="1" value={line.personas} onChange={(event) => updateLine(line.id, { personas: cleanNumber(event.target.value, 1) })} /></label>
                      <label>Precio por persona (MXN)<input type="number" min="0" step="0.01" value={tarifa?.precioServicio ?? 0} readOnly /></label>
                    </div>
                  </div>;
                })}
                {quote.some((item) => item.service) && <section className={styles.arancelBox}><h3>Arancel por servicio</h3>{quote.filter((item) => item.service).map((item) => <div className={styles.arancelLine} key={item.line.id}><span>{item.service.name}</span><strong>{currency.format(item.arancelPrice)} por solicitante</strong></div>)}</section>}
                <div className={styles.actions}><button type="button" className={styles.primary} onClick={addLine} disabled={!services.length}>＋ Agregar servicio</button></div>
              </section>
              <section className={`${styles.card} ${styles.summary}`}>
                <h2>Presupuesto</h2>
                {quote.filter((item) => item.service).map((item) => <Fragment key={item.line.id}>
                  <div className={styles.summaryLine}>
                    <span>{item.service.name}<small>{item.quantity} × {currency.format(item.servicePrice)}{item.free > 0 ? ` · Persona ${item.free} gratis${item.promoFree > 0 ? `, ${item.promoFree} gratis por promoción` : ''} · descuento −${currency.format(item.serviceDiscount)}` : ''}</small></span>
                    <strong>{currency.format(item.serviceTotal)}</strong>
                  </div>
                  <div className={`${styles.summaryLine} ${styles.summaryArancel}`}>
                    <span>Arancel · {item.service.name}<small>{item.arancelPeople} de {item.quantity} solicitantes × {currency.format(item.arancelPrice)}{item.arancelPeople < item.quantity ? ` · ${item.quantity - item.arancelPeople} exentos por descuento` : ''}</small></span>
                    <strong>{currency.format(item.arancelTotal)}</strong>
                  </div>
                </Fragment>)}
                <p className={styles.discount}>Descuentos aplicados: {currency.format(discount)}</p>
                <div className={styles.total}><span>Total general</span><strong>{currency.format(total)}</strong></div>
                <div className={styles.actions}><button type="button" className={styles.primary} onClick={printQuote} disabled={!quote.some((item) => item.service)}>Guardar PDF</button><button type="button" onClick={emailQuote} disabled={!quote.some((item) => item.service)}>Preparar correo</button></div>
              </section>
            </div>}
            <section className={styles.printDocument} aria-hidden="true">
              <header><img src={logo} alt="" /><strong><span>CONSULTORIA JAS</span><span>PRESUPUESTO</span></strong><time className={styles.printDate}>{new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date())}</time><address>Plaza Taxco, Juan Ruiz de Alarcón 9<br />Local 136 y 137,<br />Barrio de la Veracruz, 40260<br />Taxco de Alarcón, Gro.<br />T. 777-219-3613</address></header>
              <table><thead><tr><th>Descripción</th><th>Cantidad</th><th>Precio x Solicitado</th><th>Total</th></tr></thead><tbody>{quote.filter((item) => item.service).map((item) => <FragmentRows key={item.line.id} item={item} />)}</tbody><tfoot><tr><td colSpan="3">Total general</td><td>{currency.format(total)}</td></tr></tfoot></table>
              <section className={styles.printConditions}><h2>Condiciones de pago</h2><p>• <b>Pago inicial:</b> $500 MXN por solicitante.</p><p>• <b>Pago de arancel:</b> se paga directamente por el solicitante.</p><p>• <b>Pago de honorarios:</b> se liquida al enviar las citas confirmadas.</p></section>
              <section className={styles.printSignature}><p>Atentamente</p><div><img src={firma} alt="Firma administrativa" /></div><p>Firma administrativa</p><p>Consultoría JAS</p></section>
              <p className={styles.printValidity}><b>IMPORTANTE:</b> Todo presupuesto, promociones y descuentos tiene vigencia de 48 horas a partir de su emisión.</p>
            </section>
            <section className={styles.card}>
              <h2>Servicios, tarifas y aranceles</h2>
              <p>Se muestran los mismos trámites activos que aparecen en la página pública. Los descuentos por grupo reducen el precio del servicio; el arancel solo se exenta si activas esa opción.</p>
              {services.length === 0 ? <p>No hay trámites publicados activos para configurar.</p> : services.map((service) => {
                const tarifa = tariffById.get(Number(service.idTransact)) || emptyTarifa(service);
                return (
                  <div className={styles.manageRow} key={service.idTransact}>
                    <strong>{service.name}</strong>
                    <label>Precio del servicio (MXN)<input type="number" min="0" step="0.01" value={tarifa.precioServicio} onChange={(event) => setTarifa(service.idTransact, 'precioServicio', cleanNumber(event.target.value))} /></label>
                    <label>Arancel por persona (MXN)<input type="number" min="0" step="0.01" value={tarifa.arancel} onChange={(event) => setTarifa(service.idTransact, 'arancel', cleanNumber(event.target.value))} /></label>
                    <label>Personas que pagan<input type="number" min="0" step="1" value={tarifa.personasQuePagan} onChange={(event) => setTarifa(service.idTransact, 'personasQuePagan', cleanNumber(event.target.value))} /></label>
                    <label>Gratis por grupo<input type="number" min="0" step="1" value={tarifa.gratisPorGrupo} onChange={(event) => setTarifa(service.idTransact, 'gratisPorGrupo', cleanNumber(event.target.value))} /></label>
                    <label className={styles.check}><input type="checkbox" checked={Boolean(tarifa.exentarArancelAlGratis)} onChange={(event) => setTarifa(service.idTransact, 'exentarArancelAlGratis', event.target.checked)} />Exentar arancel al trámite gratis</label>
                  </div>
                );
              })}
            </section>
            <section className={styles.card}>
              <h2>Promociones entre servicios</h2>
              {promociones.map((promo) => (
                <div className={styles.promoRow} key={promo.id}>
                  <label>Al contratar<select value={promo.contratarIdTransact} onChange={(event) => setPromociones((all) => all.map((p) => p.id === promo.id ? { ...p, contratarIdTransact: Number(event.target.value) } : p))}>{services.map((service) => <option key={service.idTransact} value={service.idTransact}>{service.name}</option>)}</select></label>
                  <label>Regalar este trámite<select value={promo.regalarIdTransact} onChange={(event) => setPromociones((all) => all.map((p) => p.id === promo.id ? { ...p, regalarIdTransact: Number(event.target.value) } : p))}>{services.map((service) => <option key={service.idTransact} value={service.idTransact}>{service.name}</option>)}</select></label>
                  <label>Activar por cada<input type="number" min="1" value={promo.activarCada} onChange={(event) => setPromociones((all) => all.map((p) => p.id === promo.id ? { ...p, activarCada: cleanNumber(event.target.value, 1) } : p))} /></label>
                  <label>Servicios gratis<input type="number" min="1" value={promo.cantidadGratis} onChange={(event) => setPromociones((all) => all.map((p) => p.id === promo.id ? { ...p, cantidadGratis: cleanNumber(event.target.value, 1) } : p))} /></label>
                  <label className={styles.check}><input type="checkbox" checked={Boolean(promo.activa)} onChange={(event) => setPromociones((all) => all.map((p) => p.id === promo.id ? { ...p, activa: event.target.checked } : p))} />Activa</label>
                  <button type="button" className={styles.remove} onClick={() => setPromociones((all) => all.filter((p) => p.id !== promo.id))}>Quitar</button>
                </div>
              ))}
              <div className={styles.actions}><button type="button" onClick={addPromotion}>＋ Agregar promoción combinada</button><button type="button" className={styles.primary} onClick={saveConfig} disabled={saving}>{saving ? 'Guardando…' : 'Guardar configuración'}</button></div>
            </section>
          </>
        ) : (
          <>
            <div className={styles.titleBlock}><h1>Cotizador de trámites</h1><p>Calcula un presupuesto con los servicios publicados y las promociones vigentes.</p></div>
            {hasConfiguredPublicTarifas && <div className={styles.quoteLayout}>
              <section className={styles.card}>
                <h2>Servicios incluidos</h2>
                {lines.map((line, index) => {
                  const service = serviceById.get(Number(line.idTransact));
                  const tarifa = service ? (tariffById.get(Number(service.idTransact)) || emptyTarifa(service)) : null;
                  return <div className={styles.quoteLine} key={line.id}>
                    <div className={styles.lineHeading}><strong>Servicio {index + 1}</strong>{lines.length > 1 && <button type="button" className={styles.remove} onClick={() => setLines((all) => all.filter((item) => item.id !== line.id))}>Quitar</button>}</div>
                    <div className={styles.lineFields}>
                      <label>Trámite<select value={line.idTransact} onChange={(event) => updateLine(line.id, { idTransact: Number(event.target.value) })}><option value="">Selecciona un trámite</option>{services.map((item) => <option key={item.idTransact} value={item.idTransact} disabled={!tarifasConfiguradas.has(Number(item.idTransact))}>{item.name}{!tarifasConfiguradas.has(Number(item.idTransact)) ? ' · tarifa pendiente' : ''}</option>)}</select></label>
                      <label>Personas<input type="number" min="1" value={line.personas} onChange={(event) => updateLine(line.id, { personas: cleanNumber(event.target.value, 1) })} /></label>
                      <label>Precio por persona (MXN)<input type="number" min="0" step="0.01" value={tarifa?.precioServicio ?? 0} readOnly /></label>
                    </div>
                  </div>;
                })}
                {quote.some((item) => item.service) && <section className={styles.arancelBox}><h3>Arancel por servicio</h3>{quote.filter((item) => item.service).map((item) => <div className={styles.arancelLine} key={item.line.id}><span>{item.service.name}</span><strong>{currency.format(item.arancelPrice)} por solicitante</strong></div>)}</section>}
                <div className={styles.actions}><button type="button" className={styles.primary} onClick={addLine} disabled={!services.length}>＋ Agregar servicio</button></div>
              </section>
              <section className={`${styles.card} ${styles.summary}`}>
                <h2>Presupuesto</h2>
                {quote.filter((item) => item.service).map((item) => <Fragment key={item.line.id}>
                  <div className={styles.summaryLine}>
                    <span>{item.service.name}<small>{item.quantity} × {currency.format(item.servicePrice)}{item.free > 0 ? ` · Persona ${item.free} gratis${item.promoFree > 0 ? `, ${item.promoFree} gratis por promoción` : ''} · descuento −${currency.format(item.serviceDiscount)}` : ''}</small></span>
                    <strong>{currency.format(item.serviceTotal)}</strong>
                  </div>
                  <div className={`${styles.summaryLine} ${styles.summaryArancel}`}>
                    <span>Arancel · {item.service.name}<small>{item.arancelPeople} de {item.quantity} solicitantes × {currency.format(item.arancelPrice)}{item.arancelPeople < item.quantity ? ` · ${item.quantity - item.arancelPeople} exentos por descuento` : ''}</small></span>
                    <strong>{currency.format(item.arancelTotal)}</strong>
                  </div>
                </Fragment>)}
                <p className={styles.discount}>Descuentos aplicados: {currency.format(discount)}</p>
                <div className={styles.total}><span>Total general</span><strong>{currency.format(total)}</strong></div>
                <div className={styles.actions}><button type="button" className={styles.primary} onClick={printQuote} disabled={!quote.some((item) => item.service)}>Guardar PDF</button><button type="button" onClick={emailQuote} disabled={!quote.some((item) => item.service)}>Preparar correo</button></div>
              </section>
            </div>}
            <section className={styles.printDocument} aria-hidden="true">
              <header><img src={logo} alt="" /><strong><span>CONSULTORIA JAS</span><span>PRESUPUESTO</span></strong><time className={styles.printDate}>{new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date())}</time><address>Plaza Taxco, Juan Ruiz de Alarcón 9<br />Local 136 y 137,<br />Barrio de la Veracruz, 40260<br />Taxco de Alarcón, Gro.<br />T. 777-219-3613</address></header>
              <table><thead><tr><th>Descripción</th><th>Cantidad</th><th>Precio x Solicitado</th><th>Total</th></tr></thead><tbody>{quote.filter((item) => item.service).map((item) => <FragmentRows key={item.line.id} item={item} />)}</tbody><tfoot><tr><td colSpan="3">Total general</td><td>{currency.format(total)}</td></tr></tfoot></table>
              <section className={styles.printConditions}><h2>Condiciones de pago</h2><p>• <b>Pago inicial:</b> $500 MXN por solicitante.</p><p>• <b>Pago de arancel:</b> se paga directamente por el solicitante.</p><p>• <b>Pago de honorarios:</b> se liquida al enviar las citas confirmadas.</p></section>
              <section className={styles.printSignature}><p>Atentamente</p><div><img src={firma} alt="Firma administrativa" /></div><p>Firma administrativa</p><p>Consultoría JAS</p></section>
              <p className={styles.printValidity}><b>IMPORTANTE:</b> Todo presupuesto, promociones y descuentos tiene vigencia de 48 horas a partir de su emisión.</p>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function FragmentRows({ item }) {
  return <>
    <tr><td>{item.service.name}{item.serviceDiscount > 0 && <small className={styles.printDiscount}>descuento −{currency.format(item.serviceDiscount)}</small>}</td><td>{item.quantity}</td><td>{currency.format(item.servicePrice)}</td><td>{currency.format(item.serviceSubtotal)}{item.serviceDiscount > 0 && <small className={styles.printDiscount}>−{currency.format(item.serviceDiscount)}</small>}</td></tr>
    <tr className={styles.printArancel}><td>Arancel · {item.service.name}</td><td>{item.arancelPeople}</td><td>{currency.format(item.arancelPrice)}</td><td>{currency.format(item.arancelTotal)}</td></tr>
  </>;
}
