import React, { useState } from "react";
import { Link } from "react-router-dom";
import { Menu, X } from "lucide-react";
import Logo from "../../img/landing/logo.png";
import styles from '../../styles/landing/LandingNavbar.module.css';

function ArrowIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
      <path d="M7 17L17 7M7 7h10v10" />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}

export default function LandingNavbar({ activeSection, navSections, handleNavClick }) {
  const [menuOpen, setMenuOpen] = useState(false);

  const handleLinkClick = (sectionId) => {
    handleNavClick(sectionId);
    setMenuOpen(false);
  };

  return (
    <nav className={`${styles.nav} ${menuOpen ? styles.menuOpen : ''}`} id="nav">
      <a href="#hero" className={styles.navLogo} onClick={() => handleLinkClick('hero')}>
        <img src={Logo} alt="JAS" />
        <span>Consultoría <em>JAS</em></span>
      </a>

      <div className={styles.navLinks}>
        {navSections.map((section) => (
          <React.Fragment key={section.id}>
            <a
              href={section.href}
              onClick={() => handleLinkClick(section.id)}
              className={activeSection === section.id ? styles.active : ''}
            >
              {section.label}
            </a>
            {section.id === 'servicios' && <Link to="/Cotizar">Calcular tarifa</Link>}
          </React.Fragment>
        ))}
      </div>

      <div className={styles.navCta}>
        <a href="#agenda" className="jas-btn jas-btn-outline jas-btn-sm" onClick={() => handleLinkClick('agenda')}>
          <PhoneIcon />
          Cotizar
        </a>
        <a href="/Login" className="jas-btn jas-btn-primary jas-btn-sm">
          Iniciar sesión
          <div className="jas-arrow-rev"><ArrowIcon /></div>
        </a>
      </div>

      <button
        type="button"
        className={styles.navToggle}
        onClick={() => setMenuOpen((open) => !open)}
        aria-label={menuOpen ? 'Cerrar menú' : 'Abrir menú'}
        aria-expanded={menuOpen}
      >
        {menuOpen ? <X size={22} /> : <Menu size={22} />}
      </button>

      {menuOpen && (
        <div className={styles.navMobileMenu}>
          <div className={styles.navMobileLinks}>
            {navSections.map((section) => (
              <React.Fragment key={section.id}>
                <a
                  href={section.href}
                  onClick={() => handleLinkClick(section.id)}
                  className={activeSection === section.id ? styles.active : ''}
                >
                  {section.label}
                </a>
                {section.id === 'servicios' && <Link to="/Cotizar" onClick={() => setMenuOpen(false)}>Calcular tarifa</Link>}
              </React.Fragment>
            ))}
          </div>
          <div className={styles.navMobileCta}>
            <a href="#agenda" className="jas-btn jas-btn-outline jas-btn-sm" onClick={() => handleLinkClick('agenda')}>
              <PhoneIcon />
              Cotizar
            </a>
            <a href="/Login" className="jas-btn jas-btn-primary jas-btn-sm">
              Iniciar sesión
              <div className="jas-arrow-rev"><ArrowIcon /></div>
            </a>
          </div>
        </div>
      )}
    </nav>
  );
}
