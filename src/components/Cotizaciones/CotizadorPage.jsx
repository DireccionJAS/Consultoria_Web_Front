import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { actualizarCotizadorConfig, getAllProcess, getCotizadorConfig } from '../../api/api.js';
import AdminSidebar from '../Admin/AdminSidebar.jsx';
import EmpresaSidebar from '../Empresa/EmpresaSidebar.jsx';
import styles from '../../styles/CotizadorPage.module.css';
import logo from '../../img/logo.png';
import firma from '../../img/firma-administrativa.png';

const currency = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const PASSPORT_TERMS = [1, 3, 6, 10];
const PASSPORT_FEES_2026 = { 1: 1795, 3: 1795, 6: 2440, 10: 4280 };
const PASSPORT_BENEFIT_2026 = { 1: 460, 3: 900, 6: 1220, 10: 2140 };
const cleanNumber = (value, min = 0) => Math.max(min, Number(value) || 0);
const isMexPassport = (service) => /PASAPORTE MEXICANO/i.test(service?.name || '');
const isUsVisa = (service) => /^VISA AMERICANA/i.test((service?.name || '').trim());
const isCanadaVisa = (service) => /^VISA CANADIENSE/i.test((service?.name || '').trim());
const isQuoteService = (service) => isMexPassport(service) || isUsVisa(service) || isCanadaVisa(service);
const emptyTarifa = (service) => {
  const usVisa = isUsVisa(service);
  const canadaVisa = isCanadaVisa(service);
  const passport = isMexPassport(service);
  return {
    idTransact: service.idTransact,
    cotizable: isQuoteService(service),
    precioServicio: canadaVisa || passport ? 0 : Number(service.cost ?? service.totalPayment ?? 0),
    arancel: usVisa ? 3700 : 0,
    precioRenovacion: usVisa ? 2700 : 0,
    arancelRenovacion: usVisa ? 3700 : 0,
    precioRenovacionBiometria: 0,
    arancelRenovacionBiometria: 0,
    arancelPasaporteVigencia: passport ? { ...PASSPORT_FEES_2026 } : {},
    arancelPasaporteBeneficio: passport ? { ...PASSPORT_BENEFIT_2026 } : {},
    precioAdelantoCita: usVisa ? 1500 : 0,
    precioDs160: usVisa ? 999 : 0,
    precioAsesoriaBasica: usVisa ? 1000 : 0,
    precioAsesoriaAvanzada: usVisa ? 2000 : 0,
    personasQuePagan: passport ? 5 : usVisa ? 4 : 0,
    gratisPorGrupo: passport || usVisa ? 1 : 0,
    exentarArancelAlGratis: false,
  };
};
const mergeTarifa = (service, saved) => {
  const defaults = emptyTarifa(service);
  if (!saved) return defaults;
  const savedValues = Object.fromEntries(Object.entries(saved).filter(([, value]) => value !== null && value !== undefined));
  return {
    ...defaults,
    ...savedValues,
    cotizable: typeof saved.cotizable === 'boolean' ? saved.cotizable : defaults.cotizable,
    arancelPasaporteVigencia: { ...defaults.arancelPasaporteVigencia, ...(saved.arancelPasaporteVigencia || {}) },
    arancelPasaporteBeneficio: { ...defaults.arancelPasaporteBeneficio, ...(saved.arancelPasaporteBeneficio || {}) },
  };
};
const honorarioFor = (tarifa, service, modalidad) => {
  if (isUsVisa(service) && modalidad === 'renovacion') return Number(tarifa?.precioRenovacion) || 0;
  if (isCanadaVisa(service) && modalidad === 'renovacionBiometria') return Number(tarifa?.precioRenovacionBiometria) || 0;
  return Number(tarifa?.precioServicio) || 0;
};
const arancelFor = (tarifa, service, modalidad, vigencia, beneficio = false) => {
  if (isMexPassport(service)) {
    const rates = beneficio ? tarifa?.arancelPasaporteBeneficio : tarifa?.arancelPasaporteVigencia;
    return Number(rates?.[vigencia]) || 0;
  }
  if (isUsVisa(service) && modalidad === 'renovacion') return Number(tarifa?.arancelRenovacion) || 0;
  if (isCanadaVisa(service) && modalidad === 'renovacionBiometria') return Number(tarifa?.arancelRenovacionBiometria) || 0;
  return Number(tarifa?.arancel) || 0;
};
const tarifaListaParaPublicar = (service, tarifa) => {
  if (!tarifa || !tarifa.cotizable || Number(tarifa.precioServicio) <= 0) return false;
  if (isMexPassport(service)) return PASSPORT_TERMS.every((term) => Number(tarifa.arancelPasaporteVigencia?.[term]) > 0 && Number(tarifa.arancelPasaporteBeneficio?.[term]) > 0);
  if (isUsVisa(service)) return Number(tarifa.arancel) > 0 && Number(tarifa.precioRenovacion) > 0 && Number(tarifa.arancelRenovacion) > 0;
  return Number(tarifa.arancel) > 0;
};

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
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailAddress, setEmailAddress] = useState('');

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
        const combined = publicServices.map((service) => mergeTarifa(
          service, savedTarifas.find((tarifa) => Number(tarifa.idTransact) === Number(service.idTransact)),
        ));
        const publicIds = new Set(publicServices.map((service) => Number(service.idTransact)));
        setServices(publicServices);
        setTarifas(combined);
        setTarifasNoPublicadas(savedTarifas.filter((tarifa) => !publicIds.has(Number(tarifa.idTransact))));
        const visaAmericana = publicServices.find(isUsVisa);
        const pasaporte = publicServices.find(isMexPassport);
        const defaultPromo = visaAmericana && pasaporte ? [{
          id: 1, contratarIdTransact: visaAmericana.idTransact,
          regalarIdTransact: pasaporte.idTransact, activarCada: 1, cantidadGratis: 1, activa: true,
        }] : [];
        setPromociones(savedTarifas.length === 0 ? defaultPromo : (Array.isArray(config?.promociones) ? config.promociones : defaultPromo));
        const configuredIds = new Set(savedTarifas.map((tarifa) => Number(tarifa.idTransact)));
        setTarifasConfiguradas(configuredIds);
        const quoteServices = combined.filter((tarifa) => tarifa.cotizable).map((tarifa) =>
          publicServices.find((service) => Number(service.idTransact) === Number(tarifa.idTransact)));
        const firstConfigured = quoteServices.find((service) => configuredIds.has(Number(service?.idTransact))
          && tarifaListaParaPublicar(service, combined.find((tarifa) => Number(tarifa.idTransact) === Number(service.idTransact))));
        const firstService = manage ? quoteServices[0] : firstConfigured;
        setLines([{
          id: crypto.randomUUID(), idTransact: firstService?.idTransact ?? '', personas: 1,
          vigencia: 3, modalidad: 'primeraVez', personasConBeneficio: '', precioManual: '', arancelManual: '',
          ds160: false, asesoria: 'ninguna',
        }]);
        if (!serviceResponse?.success) setNotice('No se pudieron cargar los trámites publicados. Intenta recargar la página.');
        else if (manage && !configResponse?.success) setNotice('No se pudo cargar la configuración de tarifas.');
        else if (!manage && quoteServices.length === 0) setNotice('El cotizador todavía no tiene servicios publicados y activos.');
        else if (!manage && quoteServices.length > 0 && !firstConfigured) setNotice('Las tarifas públicas aún se están configurando. Intenta más tarde.');
      })
      .catch(() => { if (mounted) setNotice('No se pudo conectar con el cotizador. Intenta recargar la página.'); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [manage]);

  const tariffById = useMemo(() => new Map(tarifas.map((tarifa) => [Number(tarifa.idTransact), tarifa])), [tarifas]);
  const serviceById = useMemo(() => new Map(services.map((service) => [Number(service.idTransact), service])), [services]);
  const managedServices = useMemo(() => services.filter(isQuoteService), [services]);
  const quoteServices = useMemo(() => services.filter((service) => isQuoteService(service) && tariffById.get(Number(service.idTransact))?.cotizable), [services, tariffById]);
  const tarifaPublicaLista = (service) => tarifaListaParaPublicar(service, tariffById.get(Number(service?.idTransact)));
  const hasConfiguredPublicTarifas = quoteServices.some((service) => tarifasConfiguradas.has(Number(service.idTransact)) && tarifaPublicaLista(service));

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
      const passport = isMexPassport(item.service);
      const servicePrice = manage ? cleanNumber(item.line.precioManual) : honorarioFor(item.tarifa, item.service, item.line.modalidad);
      const arancelPrice = manage ? cleanNumber(item.line.arancelManual) : arancelFor(item.tarifa, item.service, item.line.modalidad, Number(item.line.vigencia) || 3);
      const benefitPrice = passport ? arancelFor(item.tarifa, item.service, item.line.modalidad, Number(item.line.vigencia) || 3, true) : arancelPrice;
      const eligibleCount = manage && passport ? Math.min(item.quantity, cleanNumber(item.line.personasConBeneficio)) : 0;
      const regularCount = item.quantity - eligibleCount;
      const serviceDiscount = servicePrice * Math.min(item.free, item.quantity);
      const serviceTotal = servicePrice * Math.max(0, item.quantity - item.free);
      const effectiveBenefitPrice = manage && passport ? arancelPrice * 0.5 : benefitPrice;
      const arancelDiscount = eligibleCount * Math.max(0, arancelPrice - effectiveBenefitPrice);
      const arancelTotal = regularCount * arancelPrice + eligibleCount * effectiveBenefitPrice;
      const extraPrices = isUsVisa(item.service) ? {
        adelantoCitaPrice: Number(item.tarifa?.precioAdelantoCita) || 0,
        ds160Price: item.line.ds160 ? Number(item.tarifa?.precioDs160) || 0 : 0,
        asesoriaPrice: item.line.asesoria === 'basica' ? Number(item.tarifa?.precioAsesoriaBasica) || 0
          : item.line.asesoria === 'avanzada' ? Number(item.tarifa?.precioAsesoriaAvanzada) || 0 : 0,
      } : { adelantoCitaPrice: 0, ds160Price: 0, asesoriaPrice: 0 };
      return {
        ...item,
        modalidad: item.line.modalidad || 'primeraVez',
        vigencia: Number(item.line.vigencia) || 3,
        passport,
        servicePrice,
        arancelPrice,
        benefitPrice,
        eligibleCount,
        regularCount,
        serviceSubtotal: servicePrice * item.quantity,
        serviceDiscount,
        serviceTotal,
        arancelPeople: item.quantity,
        arancelDiscount,
        arancelTotal,
        ...extraPrices,
        adelantoCitaTotal: extraPrices.adelantoCitaPrice * item.quantity,
        ds160Total: extraPrices.ds160Price * item.quantity,
        asesoriaTotal: extraPrices.asesoriaPrice * item.quantity,
        extrasTotal: (extraPrices.adelantoCitaPrice + extraPrices.ds160Price + extraPrices.asesoriaPrice) * item.quantity,
      };
    });
  }, [lines, promociones, serviceById, tariffById, manage]);
  const total = quote.reduce((sum, item) => sum + item.serviceTotal + item.arancelTotal + item.extrasTotal, 0);
  const discount = quote.reduce((sum, item) => sum + item.serviceDiscount + item.arancelDiscount, 0);
  const setTarifa = (idTransact, field, value) => setTarifas((current) => current.map((item) =>
    Number(item.idTransact) === Number(idTransact) ? { ...item, [field]: value } : item));
  const updateLine = (id, changes) => setLines((current) => current.map((line) => line.id === id ? { ...line, ...changes } : line));
  const addLine = () => setLines((current) => [...current, { id: crypto.randomUUID(), idTransact: quoteServices[0]?.idTransact ?? '', personas: 1, vigencia: 3, modalidad: 'primeraVez', personasConBeneficio: '', precioManual: '', arancelManual: '', ds160: false, asesoria: 'ninguna' }]);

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
    if (quoteServices.length < 2) { setNotice('Activa al menos dos de los trámites del cotizador para crear una promoción combinada.'); return; }
    setPromociones((current) => [...current, {
      id: Date.now(), contratarIdTransact: quoteServices[0].idTransact, regalarIdTransact: quoteServices[1].idTransact,
      activarCada: 1, cantidadGratis: 1, activa: true,
    }]);
  };

  const emailBody = [
    ...quote.filter((item) => item.service).flatMap((item) => [
      `${item.service.name}: ${item.quantity} × ${currency.format(item.servicePrice)}; descuento ${currency.format(item.serviceDiscount)}; subtotal ${currency.format(item.serviceTotal)}`,
      `Arancel ${item.service.name}: ${item.quantity} × ${currency.format(item.arancelPrice)} = ${currency.format(item.arancelTotal)}`,
      ...(item.adelantoCitaTotal ? [`Adelanto de cita (cargo aparte): ${currency.format(item.adelantoCitaTotal)}`] : []),
      ...(item.ds160Total ? [`DS-160: ${currency.format(item.ds160Total)}`] : []),
      ...(item.asesoriaTotal ? [`Asesoría ${item.line.asesoria}: ${currency.format(item.asesoriaTotal)}`] : []),
    ]),
    `Descuentos aplicados: ${currency.format(discount)}`,
    `Total general: ${currency.format(total)}`,
    'Vigencia: 48 horas a partir de la emisión.',
  ].join('\n');

  const printQuote = () => window.print();
  const emailQuote = (event) => {
    event?.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddress.trim())) {
      setNotice('Escribe un correo electrónico válido.');
      return;
    }
    window.location.href = `mailto:${encodeURIComponent(emailAddress.trim())}?subject=${encodeURIComponent('Presupuesto · Consultoría JAS')}&body=${encodeURIComponent(emailBody)}`;
    setEmailModalOpen(false);
  };

  const Sidebar = manage ? (window.location.pathname.startsWith('/Admin')
    ? <AdminSidebar active="cotizador" /> : <EmpresaSidebar active="cotizador" />) : null;

  if (loading) return <div className={styles.loading}>Cargando cotizador…</div>;

  return (
    <div className={`${styles.page} ${manage ? styles.panelLayout : ''}`}>
      {Sidebar}
      <main className={styles.main}>
        {manage ? <header className={styles.panelHeader}>
          <div className={styles.breadcrumb}><span>Empresa</span><span aria-hidden="true">/</span><span>Cotizaciones</span></div>
          <h1>Cotizador de trámites</h1>
        </header> : (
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
                      <label>Trámite<select value={line.idTransact} onChange={(event) => updateLine(line.id, { idTransact: Number(event.target.value), modalidad: 'primeraVez', ...(manage ? { precioManual: '', arancelManual: '', personasConBeneficio: '' } : {}) })}><option value="">Selecciona un trámite</option>{quoteServices.map((item) => { const ready = tarifasConfiguradas.has(Number(item.idTransact)) && tarifaPublicaLista(item); return <option key={item.idTransact} value={item.idTransact} disabled={!manage && !ready}>{item.name}{!manage && !ready ? ' · tarifa pendiente' : ''}</option>; })}</select></label>
                      <label>Personas<input type="number" min="1" value={line.personas} onChange={(event) => updateLine(line.id, { personas: cleanNumber(event.target.value, 1) })} /></label>
                      <label>Precio del servicio · honorarios JAS (MXN)<div className={styles.moneyInput}><span aria-hidden="true">$</span><input type="number" min="0" step="0.01" inputMode="decimal" aria-label="Precio del servicio en pesos mexicanos" value={manage ? line.precioManual : honorarioFor(tarifa, service, line.modalidad)} readOnly={!manage} onChange={(event) => updateLine(line.id, { precioManual: event.target.value })} /><span aria-hidden="true">MXN</span></div></label>
                    </div>
                    {manage && <div className={styles.manualFields}>
                      <label>Arancel por persona (MXN)<div className={styles.moneyInput}><span aria-hidden="true">$</span><input type="number" min="0" step="0.01" inputMode="decimal" aria-label="Arancel por persona en pesos mexicanos" value={line.arancelManual} onChange={(event) => updateLine(line.id, { arancelManual: event.target.value })} /><span aria-hidden="true">MXN</span></div></label>
                      {service && isMexPassport(service) && <label>Personas con beneficio SRE del 50%<input type="number" min="0" max={line.personas} placeholder="0" value={line.personasConBeneficio} onChange={(event) => updateLine(line.id, { personasConBeneficio: event.target.value })} /></label>}
                    </div>}
                    {service && isMexPassport(service) && !manage && <div className={styles.compactOptions}><label>Vigencia<select value={line.vigencia || 3} onChange={(event) => updateLine(line.id, { vigencia: Number(event.target.value) })}>{PASSPORT_TERMS.map((term) => <option key={term} value={term}>{term} {term === 1 ? 'año' : 'años'}</option>)}</select><small>1 año solo para menores de 3.</small></label></div>}
                    {service && isUsVisa(service) && <><div className={styles.compactOptions}><label>Vigencia<select value={line.modalidad || 'primeraVez'} onChange={(event) => updateLine(line.id, { modalidad: event.target.value })}><option value="primeraVez">Primera vez</option><option value="renovacion">Renovación</option></select></label></div><div className={styles.lineFields}><label className={styles.check}><input type="checkbox" checked={Boolean(line.ds160)} onChange={(event) => updateLine(line.id, { ds160: event.target.checked })} />Agregar llenado DS-160</label><label>Asesoría<select value={line.asesoria || 'ninguna'} onChange={(event) => updateLine(line.id, { asesoria: event.target.value })}><option value="ninguna">Sin asesoría</option><option value="basica">Básica · {currency.format(tarifa?.precioAsesoriaBasica || 0)}</option><option value="avanzada">Avanzada · {currency.format(tarifa?.precioAsesoriaAvanzada || 0)}</option></select></label></div></>}
                    {service && isCanadaVisa(service) && <div className={styles.lineFields}><label>Modalidad<select value={line.modalidad || 'primeraVez'} onChange={(event) => updateLine(line.id, { modalidad: event.target.value })}><option value="primeraVez">Primera vez</option><option value="renovacionBiometria" disabled={!manage && !(Number(tarifa?.precioRenovacionBiometria) > 0 && Number(tarifa?.arancelRenovacionBiometria) > 0)}>Renovación con biométricos</option></select></label></div>}
                  </div>;
                })}
                {quote.some((item) => item.service) && <section className={styles.arancelBox}><h3>Arancel por servicio</h3>{quote.filter((item) => item.service).map((item) => <div className={styles.arancelLine} key={item.line.id}><span>{item.service.name}<small>{item.quantity} persona(s) × {currency.format(item.arancelPrice)}{manage && item.passport && item.eligibleCount > 0 ? ` · ${item.eligibleCount} con beneficio SRE` : ''}</small></span><strong>{currency.format(item.arancelTotal)}</strong></div>)}</section>}
                <div className={styles.actions}><button type="button" className={styles.primary} onClick={addLine} disabled={!quoteServices.length}>＋ Agregar servicio</button></div>
              </section>
              <section className={`${styles.card} ${styles.summary}`}>
                <h2>Presupuesto</h2>
                {quote.filter((item) => item.service).map((item) => <Fragment key={item.line.id}>
                  <div className={styles.summaryLine}>
                    <span>{item.service.name}<small>{item.quantity} × {currency.format(item.servicePrice)}{item.passport && !manage ? ` · Vigencia ${item.vigencia} ${item.vigencia === 1 ? 'año' : 'años'}` : ''}{item.free > 0 ? ` · ${item.free} gratis${item.promoFree > 0 ? `, ${item.promoFree} por promoción` : ''} · descuento −${currency.format(item.serviceDiscount)}` : ''}</small></span>
                    <strong>{currency.format(item.serviceTotal)}</strong>
                  </div>
                  {isUsVisa(item.service) && item.extrasTotal > 0 && <div className={styles.summaryLine}><span>Cargos adicionales de Visa EE. UU.<small>{item.adelantoCitaTotal > 0 ? 'Adelanto de cita (se cobra aparte)' : ''}{item.ds160Total ? ` · DS-160 ${currency.format(item.ds160Price)} por persona` : ''}{item.asesoriaTotal ? ` · asesoría ${item.line.asesoria}` : ''}</small></span><strong>{currency.format(item.extrasTotal)}</strong></div>}
                  <div className={`${styles.summaryLine} ${styles.summaryArancel}`}>
                    <span>Arancel · {item.service.name}<small>{item.quantity} solicitantes × {currency.format(item.arancelPrice)}{item.passport && item.eligibleCount > 0 ? ` · ${item.eligibleCount} con beneficio SRE · ahorro ${currency.format(item.arancelDiscount)}` : ''}</small></span>
                    <strong>{currency.format(item.arancelTotal)}</strong>
                  </div>
                </Fragment>)}
                <p className={styles.discount}>Descuentos aplicados: {currency.format(discount)}</p>
                <div className={styles.total}><span>Total general</span><strong>{currency.format(total)}</strong></div>
                <div className={styles.actions}><button type="button" className={styles.primary} onClick={printQuote} disabled={!quote.some((item) => item.service)}>Guardar PDF</button><button type="button" onClick={() => setEmailModalOpen((open) => !open)} disabled={!quote.some((item) => item.service)}>Preparar correo</button></div>
                {emailModalOpen && <form className={styles.emailInline} onSubmit={emailQuote}><label>Correo del destinatario<input autoFocus type="email" value={emailAddress} onChange={(event) => setEmailAddress(event.target.value)} required /></label><button className={styles.emailDraftButton} type="submit">Abrir borrador</button></form>}
              </section>
            </div>}
            <section className={styles.printDocument} aria-hidden="true">
              <header><img src={logo} alt="" /><strong><span>CONSULTORIA JAS</span><span>PRESUPUESTO</span></strong><time className={styles.printDate}>{new Intl.DateTimeFormat('es-MX', { day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date())}</time><address>Plaza Taxco, Juan Ruiz de Alarcón 9<br />Local 136 y 137,<br />Barrio de la Veracruz, 40260<br />Taxco de Alarcón, Gro.<br />T. 777-219-3613</address></header>
              <table><thead><tr><th>Descripción</th><th>Cantidad</th><th>Precio x Solicitado</th><th>Total</th></tr></thead><tbody>{quote.filter((item) => item.service).map((item) => <FragmentRows key={item.line.id} item={item} manage={manage} />)}</tbody><tfoot><tr><td colSpan="3">Total general</td><td>{currency.format(total)}</td></tr></tfoot></table>
              <section className={styles.printConditions}><h2>Condiciones de pago</h2><p>• <b>Pago inicial:</b> $500 MXN por solicitante.</p><p>• <b>Pago de arancel:</b> se paga directamente por el solicitante.</p><p>• <b>Pago de honorarios:</b> se liquida al enviar las citas confirmadas.</p></section>
              <section className={styles.printSignature}><p>Atentamente</p><div><img src={firma} alt="Firma administrativa" /></div><p>Firma administrativa</p><p>Consultoría JAS</p></section>
              <p className={styles.printValidity}><b>IMPORTANTE:</b> Todo presupuesto, promociones y descuentos tiene vigencia de 48 horas a partir de su emisión.</p>
            </section>
            <section className={`${styles.card} ${styles.managePricing}`}>
              <h2>Precios de los trámites</h2>
              <p><b>Honorarios</b> es el cobro de JAS. <b>Arancel</b> es el pago oficial. Los descuentos solo bajan honorarios.</p>
              {managedServices.length === 0 ? <p>No hay Visa americana, Pasaporte mexicano o Visa canadiense publicados y activos para configurar.</p> : managedServices.map((service) => {
                const tarifa = tariffById.get(Number(service.idTransact)) || emptyTarifa(service);
                return (
                  <div className={styles.manageRow} key={service.idTransact}>
                    <div className={styles.serviceConfigHeading}><strong>{service.name}</strong><label className={styles.check}><input type="checkbox" checked={Boolean(tarifa.cotizable)} onChange={(event) => setTarifa(service.idTransact, 'cotizable', event.target.checked)} />Mostrar en el cotizador público</label></div>
                    <div className={styles.manageGrid}>
                      <label>Precio del servicio (MXN)<input type="number" min="0" step="0.01" value={tarifa.precioServicio} onChange={(event) => setTarifa(service.idTransact, 'precioServicio', cleanNumber(event.target.value))} /></label>
                      {isMexPassport(service) ? <label>Arancel oficial (MXN)<input type="number" min="0" step="0.01" value={tarifa.arancelPasaporteVigencia?.[3] ?? 0} onChange={(event) => { const amount = cleanNumber(event.target.value); setTarifa(service.idTransact, 'arancelPasaporteVigencia', { ...tarifa.arancelPasaporteVigencia, 1: amount, 3: amount }); }} /></label> : <label>Arancel por persona (MXN)<input type="number" min="0" step="0.01" value={tarifa.arancel} onChange={(event) => setTarifa(service.idTransact, 'arancel', cleanNumber(event.target.value))} /></label>}
                    </div>
                    {isCanadaVisa(service) && <p className={styles.helper}>Total actual: {currency.format((Number(tarifa.precioServicio) || 0) + (Number(tarifa.arancel) || 0))}. Referencia: $6,500 primera vez y $5,000 con biométricos.</p>}
                    {isUsVisa(service) && <details className={styles.advanced}><summary>Renovación y servicios opcionales</summary><div className={styles.manageGrid}><label>Honorarios de renovación<input type="number" min="0" value={tarifa.precioRenovacion} onChange={(event) => setTarifa(service.idTransact, 'precioRenovacion', cleanNumber(event.target.value))} /></label><label>Arancel de renovación<input type="number" min="0" value={tarifa.arancelRenovacion} onChange={(event) => setTarifa(service.idTransact, 'arancelRenovacion', cleanNumber(event.target.value))} /></label><label>Adelanto de cita (se cobra aparte)<input type="number" min="0" value={tarifa.precioAdelantoCita} onChange={(event) => setTarifa(service.idTransact, 'precioAdelantoCita', cleanNumber(event.target.value))} /></label><label>Llenado DS-160 (opcional)<input type="number" min="0" value={tarifa.precioDs160} onChange={(event) => setTarifa(service.idTransact, 'precioDs160', cleanNumber(event.target.value))} /></label><label>Asesoría básica (opcional)<input type="number" min="0" value={tarifa.precioAsesoriaBasica} onChange={(event) => setTarifa(service.idTransact, 'precioAsesoriaBasica', cleanNumber(event.target.value))} /></label><label>Asesoría avanzada (opcional)<input type="number" min="0" value={tarifa.precioAsesoriaAvanzada} onChange={(event) => setTarifa(service.idTransact, 'precioAsesoriaAvanzada', cleanNumber(event.target.value))} /></label></div></details>}
                    {isCanadaVisa(service) && <details className={styles.advanced}><summary>Renovación con biométricos</summary><div className={styles.manageGrid}><label>Honorarios<input type="number" min="0" value={tarifa.precioRenovacionBiometria} onChange={(event) => setTarifa(service.idTransact, 'precioRenovacionBiometria', cleanNumber(event.target.value))} /></label><label>Arancel<input type="number" min="0" value={tarifa.arancelRenovacionBiometria} onChange={(event) => setTarifa(service.idTransact, 'arancelRenovacionBiometria', cleanNumber(event.target.value))} /></label></div><p className={styles.helper}>Total actual: {currency.format((Number(tarifa.precioRenovacionBiometria) || 0) + (Number(tarifa.arancelRenovacionBiometria) || 0))}. Referencia: $5,000.</p></details>}
                    <details open className={styles.advanced}><summary>Descuento por grupo</summary><p className={styles.helper}>{tarifa.personasQuePagan > 0 && tarifa.gratisPorGrupo > 0 ? `Por cada ${tarifa.personasQuePagan} personas que pagan, se regalan ${tarifa.gratisPorGrupo} más. Solo se descuentan honorarios; el arancel se cobra completo.` : 'No hay descuento por grupo activo.'}</p><div className={styles.manageGrid}><label>Personas que pagan<input type="number" min="0" step="1" value={tarifa.personasQuePagan} onChange={(event) => setTarifa(service.idTransact, 'personasQuePagan', cleanNumber(event.target.value))} /></label><label>Personas gratis<input type="number" min="0" step="1" value={tarifa.gratisPorGrupo} onChange={(event) => setTarifa(service.idTransact, 'gratisPorGrupo', cleanNumber(event.target.value))} /></label></div></details>
                    {isMexPassport(service) && <details className={styles.advanced}><summary>Otras vigencias y beneficio SRE</summary><div className={styles.manageGrid}>{PASSPORT_TERMS.filter((term) => term !== 3).map((term) => <label key={term}>Arancel oficial · {term} {term === 1 ? 'año' : 'años'}<input type="number" min="0" value={term === 1 ? (tarifa.arancelPasaporteVigencia?.[3] ?? '') : (tarifa.arancelPasaporteVigencia?.[term] ?? '')} onChange={(event) => { const amount = cleanNumber(event.target.value); setTarifa(service.idTransact, 'arancelPasaporteVigencia', { ...tarifa.arancelPasaporteVigencia, [term]: amount, ...(term === 1 ? { 3: amount } : {}) }); }} /></label>)}</div><details className={styles.innerDetails}><summary>Importes con beneficio SRE del 50% (solo panel)</summary><div className={styles.manageGrid}>{PASSPORT_TERMS.map((term) => <label key={term}>Arancel oficial · {term} {term === 1 ? 'año' : 'años'}<input type="number" min="0" value={tarifa.arancelPasaporteBeneficio?.[term] ?? ''} onChange={(event) => setTarifa(service.idTransact, 'arancelPasaporteBeneficio', { ...tarifa.arancelPasaporteBeneficio, [term]: cleanNumber(event.target.value) })} /></label>)}</div><p className={styles.helper}>En la cotización interna se indica cuántas personas califican. Al cliente no se le pregunta aquí.</p></details></details>}
                  </div>
                );
              })}
            </section>
            <section className={styles.card}>
              <h2>Promociones y regalos</h2>
              <p>Ejemplo: al contratar Visa americana, puedes regalar Pasaporte. El regalo solo descuenta honorarios.</p>
              {promociones.filter((promo) => quoteServices.some((service) => Number(service.idTransact) === Number(promo.contratarIdTransact)) && quoteServices.some((service) => Number(service.idTransact) === Number(promo.regalarIdTransact))).map((promo) => (
                <div className={styles.promoRow} key={promo.id}>
                  <label>Al contratar<select value={promo.contratarIdTransact} onChange={(event) => setPromociones((all) => all.map((p) => p.id === promo.id ? { ...p, contratarIdTransact: Number(event.target.value) } : p))}>{quoteServices.map((service) => <option key={service.idTransact} value={service.idTransact}>{service.name}</option>)}</select></label>
                  <label>Regalar este trámite<select value={promo.regalarIdTransact} onChange={(event) => setPromociones((all) => all.map((p) => p.id === promo.id ? { ...p, regalarIdTransact: Number(event.target.value) } : p))}>{quoteServices.map((service) => <option key={service.idTransact} value={service.idTransact}>{service.name}</option>)}</select></label>
                  <label>Cada cuántos trámites<input type="number" min="1" value={promo.activarCada} onChange={(event) => setPromociones((all) => all.map((p) => p.id === promo.id ? { ...p, activarCada: cleanNumber(event.target.value, 1) } : p))} /></label>
                  <label>Cuántos trámites regalar<input type="number" min="1" value={promo.cantidadGratis} onChange={(event) => setPromociones((all) => all.map((p) => p.id === promo.id ? { ...p, cantidadGratis: cleanNumber(event.target.value, 1) } : p))} /></label>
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
                      <label>Trámite<select value={line.idTransact} onChange={(event) => updateLine(line.id, { idTransact: Number(event.target.value), modalidad: 'primeraVez' })}><option value="">Selecciona un trámite</option>{quoteServices.map((item) => { const ready = tarifasConfiguradas.has(Number(item.idTransact)) && tarifaPublicaLista(item); return <option key={item.idTransact} value={item.idTransact} disabled={!ready}>{item.name}{!ready ? ' · tarifa pendiente' : ''}</option>; })}</select></label>
                      <label>Personas<input type="number" min="1" value={line.personas} onChange={(event) => updateLine(line.id, { personas: cleanNumber(event.target.value, 1) })} /></label>
                      <label>Precio del servicio · honorarios JAS (MXN)<input type="number" min="0" step="0.01" value={honorarioFor(tarifa, service, line.modalidad)} readOnly /></label>
                    </div>
                    {service && isMexPassport(service) && <div className={styles.compactOptions}><label>Vigencia<select value={line.vigencia || 3} onChange={(event) => updateLine(line.id, { vigencia: Number(event.target.value) })}>{PASSPORT_TERMS.map((term) => <option key={term} value={term}>{term} {term === 1 ? 'año' : 'años'}</option>)}</select><small>1 año solo para menores de 3.</small></label></div>}
                    {service && isUsVisa(service) && <><div className={styles.compactOptions}><label>Vigencia<select value={line.modalidad || 'primeraVez'} onChange={(event) => updateLine(line.id, { modalidad: event.target.value })}><option value="primeraVez">Primera vez</option><option value="renovacion">Renovación</option></select></label></div><div className={styles.lineFields}><label className={styles.check}><input type="checkbox" checked={Boolean(line.ds160)} onChange={(event) => updateLine(line.id, { ds160: event.target.checked })} />Agregar llenado DS-160</label><label>Asesoría<select value={line.asesoria || 'ninguna'} onChange={(event) => updateLine(line.id, { asesoria: event.target.value })}><option value="ninguna">Sin asesoría</option><option value="basica">Básica · {currency.format(tarifa?.precioAsesoriaBasica || 0)}</option><option value="avanzada">Avanzada · {currency.format(tarifa?.precioAsesoriaAvanzada || 0)}</option></select></label></div></>}
                    {service && isCanadaVisa(service) && <div className={styles.lineFields}><label>Modalidad<select value={line.modalidad || 'primeraVez'} onChange={(event) => updateLine(line.id, { modalidad: event.target.value })}><option value="primeraVez">Primera vez</option><option value="renovacionBiometria" disabled={!(Number(tarifa?.precioRenovacionBiometria) > 0 && Number(tarifa?.arancelRenovacionBiometria) > 0)}>Renovación con biométricos</option></select></label></div>}
                  </div>;
                })}
                {quote.some((item) => item.service) && <section className={styles.arancelBox}><h3>Arancel por servicio</h3>{quote.filter((item) => item.service).map((item) => <div className={styles.arancelLine} key={item.line.id}><span>{item.service.name}</span><strong>{currency.format(item.arancelPrice)} por solicitante</strong></div>)}</section>}
                <div className={styles.actions}><button type="button" className={styles.primary} onClick={addLine} disabled={!quoteServices.length}>＋ Agregar servicio</button></div>
              </section>
              <section className={`${styles.card} ${styles.summary}`}>
                <h2>Presupuesto</h2>
                {quote.filter((item) => item.service).map((item) => <Fragment key={item.line.id}>
                  <div className={styles.summaryLine}>
                    <span>{item.service.name}<small>{item.quantity} × {currency.format(item.servicePrice)}{item.passport ? ` · Vigencia ${item.vigencia} ${item.vigencia === 1 ? 'año' : 'años'}` : ''}{item.free > 0 ? ` · ${item.free} gratis${item.promoFree > 0 ? `, ${item.promoFree} por promoción` : ''} · descuento −${currency.format(item.serviceDiscount)}` : ''}</small></span>
                    <strong>{currency.format(item.serviceTotal)}</strong>
                  </div>
                  {isUsVisa(item.service) && <div className={styles.summaryLine}><span>Cargos adicionales de Visa EE. UU.<small>Adelanto de cita (se cobra aparte){item.ds160Total ? ` · DS-160 ${currency.format(item.ds160Price)} por persona` : ''}{item.asesoriaTotal ? ` · asesoría ${item.line.asesoria}` : ''}</small></span><strong>{currency.format(item.extrasTotal)}</strong></div>}
                  <div className={`${styles.summaryLine} ${styles.summaryArancel}`}>
                    <span>Arancel · {item.service.name}<small>{item.arancelPeople} de {item.quantity} solicitantes × {currency.format(item.arancelPrice)}{item.arancelPeople < item.quantity ? ` · ${item.quantity - item.arancelPeople} exentos por descuento` : ''}</small></span>
                    <strong>{currency.format(item.arancelTotal)}</strong>
                  </div>
                </Fragment>)}
                <p className={styles.discount}>Descuentos aplicados: {currency.format(discount)}</p>
                <div className={styles.total}><span>Total general</span><strong>{currency.format(total)}</strong></div>
                <div className={styles.actions}><button type="button" className={styles.primary} onClick={printQuote} disabled={!quote.some((item) => item.service)}>Guardar PDF</button><button type="button" onClick={() => setEmailModalOpen((open) => !open)} disabled={!quote.some((item) => item.service)}>Preparar correo</button></div>
                {emailModalOpen && <form className={styles.emailInline} onSubmit={emailQuote}><label>Correo del destinatario<input autoFocus type="email" value={emailAddress} onChange={(event) => setEmailAddress(event.target.value)} required /></label><button className={styles.emailDraftButton} type="submit">Abrir borrador</button></form>}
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

function FragmentRows({ item, manage = false }) {
  return <>
    <tr><td>{item.service.name}{item.passport && !manage && <small className={styles.printDiscount}>Vigencia: {item.vigencia} {item.vigencia === 1 ? 'año' : 'años'}</small>}{item.serviceDiscount > 0 && <small className={styles.printDiscount}>descuento −{currency.format(item.serviceDiscount)}</small>}</td><td>{item.quantity}</td><td>{currency.format(item.servicePrice)}</td><td>{item.serviceSubtotal - item.serviceDiscount > 0 ? currency.format(item.serviceSubtotal - item.serviceDiscount) : currency.format(0)}</td></tr>
    <tr className={styles.printArancel}><td>Arancel · {item.service.name}{item.arancelDiscount > 0 && <small className={styles.printDiscount}>Beneficio SRE −{currency.format(item.arancelDiscount)}</small>}</td><td>{item.arancelPeople}</td><td>{currency.format(item.arancelPrice)}</td><td>{currency.format(item.arancelTotal)}</td></tr>
    {item.adelantoCitaTotal > 0 && <tr><td>Adelanto de cita (cargo aparte)</td><td>{item.quantity}</td><td>{currency.format(item.adelantoCitaPrice)}</td><td>{currency.format(item.adelantoCitaTotal)}</td></tr>}
    {item.ds160Total > 0 && <tr><td>Llenado DS-160</td><td>{item.quantity}</td><td>{currency.format(item.ds160Price)}</td><td>{currency.format(item.ds160Total)}</td></tr>}
    {item.asesoriaTotal > 0 && <tr><td>Asesoría {item.line.asesoria}</td><td>{item.quantity}</td><td>{currency.format(item.asesoriaPrice)}</td><td>{currency.format(item.asesoriaTotal)}</td></tr>}
  </>;
}
