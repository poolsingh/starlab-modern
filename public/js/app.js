(() => {
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);
  const app = $('#app');
  let currentUser = null;
  let authToken = localStorage.getItem('sl_token');
  let demoMode = false;
  let demoStep = 0;

  // ─── UTILITIES ───
  function toast(msg, type = 'success') {
    const c = $('#toast-container');
    const t = document.createElement('div');
    t.className = `toast toast-${type}`;
    const icon = type === 'success' ? 'check-circle' : type === 'error' ? 'exclamation-circle' : 'info-circle';
    t.innerHTML = `<i class="fas fa-${icon}"></i> ${msg}`;
    c.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 3000);
  }

  async function api(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (authToken) headers['Authorization'] = 'Bearer ' + authToken;
    try {
      const res = await fetch('/api' + path, { headers, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed');
      return data;
    } catch (e) { toast(e.message, 'error'); throw e; }
  }

  const fmt$ = (n) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2 });
  const fmtD = (d) => { if (!d) return '-'; return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); };
  const fmtDT = (d) => { if (!d) return '-'; return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };

  function modal(title, html) {
    const o = document.createElement('div');
    o.className = 'modal-overlay';
    o.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:9999;display:flex;align-items:center;justify-content:center;padding:24px';
    o.innerHTML = `<div style="background:#fff;border-radius:16px;max-width:700px;width:100%;max-height:85vh;overflow-y:auto">
      <div style="padding:20px 24px;border-bottom:1px solid #E5E7EB;display:flex;align-items:center;justify-content:space-between">
        <h2 style="font-size:1.125rem;font-weight:700">${title}</h2>
        <button onclick="this.closest('.modal-overlay').remove()" style="width:32px;height:32px;border-radius:8px;border:none;background:#F3F4F6;cursor:pointer;font-size:1rem;display:flex;align-items:center;justify-content:center">&times;</button>
      </div>
      <div style="padding:24px">${html}</div>
    </div>`;
    o.addEventListener('click', (e) => { if (e.target === o) o.remove(); });
    document.body.appendChild(o);
  }

  // ─── AUTH ───
  async function tryRestore() {
    if (!authToken) return;
    try {
      const data = await api('/auth/me');
      currentUser = data.user || data;
    } catch { authToken = null; localStorage.removeItem('sl_token'); currentUser = null; }
  }

  async function login(username, password) {
    const data = await api('/auth/login', { method: 'POST', body: { username, password } });
    authToken = data.token;
    currentUser = data.user;
    localStorage.setItem('sl_token', authToken);
    return data.user;
  }

  function logout() {
    authToken = null; currentUser = null;
    localStorage.removeItem('sl_token');
    location.hash = '#/';
    navigate();
  }

  // ─── DEMO DATA ───
  const demoSteps = [
    { route: '/', title: 'Welcome to StarLab', desc: 'Modern, AI-powered laboratory services website with a clean hero section, stats, and service overview.' },
    { route: '/about', title: 'About StarLab', desc: 'Company story, mission, vision, and values — all in one clean page with no duplication.' },
    { route: '/services', title: 'Services Hub', desc: 'All 6 services consolidated into a single tabbed page. No more scattered, near-empty subpages.' },
    { route: '/requisition', title: 'Online Requisition', desc: 'Fillable order form with AI-assisted test suggestions and diagnosis code recommendations.' },
    { route: '/portal', title: 'Physician Portal', desc: 'Secure login for physicians to view orders, track results, and manage their account.' },
    { route: '/pay-bill', title: 'Pay Bill Online', desc: 'Secure payment form with real-time validation and receipt generation.' },
    { route: '/support', title: 'Remote Support', desc: 'Step-by-step instructions for remote assistance with downloadable support module.' },
    { route: '/contact', title: 'Contact Us', desc: 'Single source of truth for all contact information with an integrated contact form.' },
    { route: '/crm', title: 'CRM Dashboard', desc: 'Internal admin dashboard with customer management, interaction tracking, and analytics.' },
  ];

  const demoROIs = [
    { icon: 'fa-clock', label: 'Time Saved', value: '75%', desc: 'Reduction in form processing time with AI-assisted requisitions' },
    { icon: 'fa-users', label: 'Patient Satisfaction', value: '92%', desc: 'Patient satisfaction rate with mobile phlebotomy service' },
    { icon: 'fa-chart-line', label: 'Revenue Growth', value: '34%', desc: 'Average revenue growth for partner physicians in first year' },
  ];

  // ─── PAGE: HOME ───
  const pages = {};
  pages.home = () => `
    <section class="hero">
      <div class="container hero-inner">
        <div class="hero-text">
          <div class="hero-badge"><i class="fas fa-award"></i> CLIA Certified Laboratory</div>
          <h1>Accurate <span>Laboratory</span> Testing You Can Trust</h1>
          <p class="hero-desc">StarLab is a full-service clinical laboratory delivering fast, accurate, and reliable diagnostic results to healthcare providers across the Chicagoland area.</p>
          <div class="hero-actions">
            <a href="#/requisition" class="btn btn-primary btn-lg"><i class="fas fa-file-medical"></i> Submit Requisition</a>
            <a href="#/services" class="btn btn-outline btn-lg"><i class="fas fa-info-circle"></i> Our Services</a>
          </div>
          <div class="hero-stats">
            <div class="hero-stat"><div class="hero-stat-num">10+</div><div class="hero-stat-label">Years Experience</div></div>
            <div class="hero-stat"><div class="hero-stat-num">6</div><div class="hero-stat-label">Counties Served</div></div>
            <div class="hero-stat"><div class="hero-stat-num">24/7</div><div class="hero-stat-label">Support Available</div></div>
          </div>
        </div>
        <div class="hero-visual">
          <div class="hero-card">
            <div class="hero-card-title"><i class="fas fa-microscope"></i> Testing Services</div>
            <div class="hero-tests">
              ${['General Chemistry','Hematology','Coagulation','Clinical Microscopy','Toxicology','Therapeutic Drugs','Microbiology','Immunology','Endocrinology','UTI Molecular'].map(t =>
                `<div class="hero-test"><i class="fas fa-circle"></i> ${t}</div>`
              ).join('')}
            </div>
          </div>
        </div>
      </div>
    </section>

    <div class="container">
      <div class="info-bar">
        <div class="info-card"><i class="fas fa-phone-alt"></i><h3>Call Us</h3><p>(847) 329-7500</p></div>
        <div class="info-card"><i class="fas fa-map-marker-alt"></i><h3>Location</h3><p>Franklin Park, IL 60131</p></div>
        <div class="info-card"><i class="fas fa-fax"></i><h3>Fax</h3><p>(847) 329-7503</p></div>
        <div class="info-card"><i class="fas fa-envelope"></i><h3>Email</h3><p>info@starlabcorp.com</p></div>
      </div>
    </div>

    <section class="section">
      <div class="container">
        <div class="section-header">
          <h2>Our Services</h2>
          <p>Comprehensive laboratory solutions designed to meet the needs of healthcare providers and patients</p>
        </div>
        <div class="services-grid">
          ${[
            { icon: 'fa-flask', title: 'Laboratory Testing', desc: 'Full spectrum of clinical testing including chemistry, hematology, microbiology, and specialized diagnostics.', link: '/services' },
            { icon: 'fa-syringe', title: 'Mobile Phlebotomy', desc: 'Professional phlebotomists come to your patients. Perfect for homebound, elderly, or busy patients.', link: '/services' },
            { icon: 'fa-hospital', title: 'Drawing Station', desc: 'Convenient walk-in blood draw location with extended hours in Franklin Park.', link: '/services' },
            { icon: 'fa-truck', title: 'Courier Service', desc: 'Reliable same-day specimen pickup and delivery across the Chicagoland area.', link: '/services' },
            { icon: 'fa-headset', title: 'Customer Service', desc: 'Dedicated support team available 24/7 for order inquiries, results, and assistance.', link: '/services' },
            { icon: 'fa-vials', title: 'Specimen Collection', desc: 'Complete collection supplies, kits, and handling protocols for healthcare facilities.', link: '/services' },
          ].map(s => `
            <div class="service-card" onclick="location.hash='#${s.link}'">
              <div class="service-card-icon"><i class="fas ${s.icon}"></i></div>
              <h3>${s.title}</h3>
              <p>${s.desc}</p>
              <span class="card-link">Learn more <i class="fas fa-arrow-right"></i></span>
            </div>
          `).join('')}
        </div>
      </div>
    </section>

    <section class="section section-alt">
      <div class="container">
        <div class="section-header">
          <h2>Why Choose StarLab</h2>
          <p>We are committed to delivering the highest quality laboratory services with compassion and precision</p>
        </div>
        <div class="features-grid">
          ${[
            { icon: 'fa-bullseye', title: 'Mission', desc: 'To provide accurate, timely, and compassionate laboratory services that improve patient outcomes and support healthcare providers in delivering exceptional care.' },
            { icon: 'fa-eye', title: 'Vision', desc: 'To be the leading clinical laboratory in the Chicagoland area, known for innovation, accuracy, and patient-centered service.' },
            { icon: 'fa-heart', title: 'Values', desc: 'Quality, integrity, compassion, innovation, and collaboration. These core values guide every aspect of our work.' },
          ].map(f => `
            <div class="feature-card">
              <div class="feature-card-icon"><i class="fas ${f.icon}"></i></div>
              <h3>${f.title}</h3>
              <p>${f.desc}</p>
            </div>
          `).join('')}
        </div>
      </div>
    </section>

    <section class="section section-dark">
      <div class="container text-center">
        <h2 style="font-size:2rem;font-weight:800;margin-bottom:12px">Ready to Get Started?</h2>
        <p style="color:rgba(255,255,255,.7);margin-bottom:28px;max-width:500px;margin-left:auto;margin-right:auto">Submit a requisition online or contact us to learn how StarLab can serve your practice.</p>
        <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap">
          <a href="#/requisition" class="btn btn-primary btn-lg"><i class="fas fa-file-medical"></i> Submit Requisition</a>
          <a href="#/contact" class="btn btn-outline btn-lg" style="color:#fff;border-color:rgba(255,255,255,.4)"><i class="fas fa-phone"></i> Contact Us</a>
        </div>
      </div>
    </section>`;

  // ─── PAGE: ABOUT ───
  pages.about = () => `
    <div class="page-header">
      <div class="container">
        <div class="breadcrumb"><a href="#/">Home</a> <i class="fas fa-chevron-right"></i> <span>About Us</span></div>
        <h1>About StarLab Corp</h1>
        <p>Dedicated to advancing healthcare through accurate laboratory diagnostics</p>
      </div>
    </div>
    <section class="content-page">
      <div class="container content-grid">
        <div class="content-main">
          <h2>Our Story</h2>
          <p>StarLab Corp is a full-service clinical laboratory committed to providing accurate and timely diagnostic results to healthcare providers and patients in the Chicagoland area. With years of experience in the medical laboratory industry, our team of skilled professionals combines expertise with cutting-edge technology to deliver reliable testing services.</p>
          <p>Our state-of-the-art facility is equipped with the latest analytical instruments and operates under strict quality control measures to ensure the highest standards of accuracy and precision in every test we perform.</p>

          <h2>Mission</h2>
          <p>To provide accurate, timely, and compassionate laboratory services that improve patient outcomes and support healthcare providers in delivering exceptional care. We strive to be a trusted partner in the diagnostic process, ensuring that every result we deliver contributes to better health decisions.</p>

          <h2>Vision</h2>
          <p>To be the leading clinical laboratory in the Chicagoland area, known for innovation, accuracy, and patient-centered service. We envision a future where laboratory diagnostics are seamlessly integrated into healthcare delivery, enabling personalized and proactive patient care.</p>

          <h2>Our Values</h2>
          <div class="features-grid" style="margin-top:16px">
            ${[
              { icon: 'fa-medal', title: 'Quality', desc: 'We maintain the highest standards of accuracy and precision in every test we perform, with continuous quality improvement processes.' },
              { icon: 'fa-handshake', title: 'Integrity', desc: 'We conduct our business with honesty, transparency, and ethical practices, building trust with our partners and patients.' },
              { icon: 'fa-heart', title: 'Compassion', desc: 'We understand that behind every specimen is a patient. We approach our work with care and empathy.' },
              { icon: 'fa-lightbulb', title: 'Innovation', desc: 'We continuously invest in new technologies and methodologies to improve the quality and efficiency of our services.' },
              { icon: 'fa-users', title: 'Collaboration', desc: 'We work closely with healthcare providers to ensure our services meet their needs and support optimal patient outcomes.' },
              { icon: 'fa-clock', title: 'Timeliness', desc: 'We understand the importance of rapid turnaround times in healthcare and are committed to delivering results when they are needed.' },
            ].map(v => `
              <div class="feature-card">
                <div class="feature-card-icon"><i class="fas ${v.icon}"></i></div>
                <h3>${v.title}</h3>
                <p>${v.desc}</p>
              </div>
            `).join('')}
          </div>

          <h2>Our Commitment</h2>
          <p>At StarLab Corp, we are committed to continuous improvement and excellence in everything we do. Our laboratory is regularly inspected and certified to ensure compliance with all applicable regulations and standards. We invest in ongoing training and education for our staff to stay current with the latest developments in laboratory medicine.</p>
          <p>We believe that accurate laboratory testing is fundamental to good healthcare, and we take our role in the diagnostic process very seriously. Every sample that comes through our laboratory receives the same level of attention and care, regardless of the complexity of the test.</p>
        </div>
        <div class="content-sidebar">
          <div class="sidebar-card">
            <h4>Contact Information</h4>
            <div class="contact-line"><i class="fas fa-map-marker-alt"></i> 9213 Parklane Ave, Franklin Park, IL 60131</div>
            <div class="contact-line"><i class="fas fa-phone"></i> (847) 329-7500</div>
            <div class="contact-line"><i class="fas fa-fax"></i> (847) 329-7503</div>
            <div class="contact-line"><i class="fas fa-envelope"></i> info@starlabcorp.com</div>
            <a href="#/contact" class="btn btn-primary btn-block btn-sm">Get in Touch</a>
          </div>
          <div class="sidebar-card">
            <h4>Service Hours</h4>
            <p>Monday – Friday: 7:00 AM – 5:00 PM<br>Saturday: 8:00 AM – 12:00 PM<br>Sunday: Closed</p>
            <p style="margin-top:8px;font-weight:600;color:var(--c-primary)">24/7 Emergency Support Available</p>
          </div>
          <div class="sidebar-card">
            <h4>Downloads</h4>
            <a href="/downloads/fillable_lab_form.pdf" target="_blank" class="btn btn-ghost btn-block btn-sm" style="margin-bottom:8px"><i class="fas fa-download"></i> Lab Requisition Form</a>
            <a href="/downloads/starlab_brochure.pdf" target="_blank" class="btn btn-ghost btn-block btn-sm"><i class="fas fa-download"></i> Company Brochure</a>
          </div>
        </div>
      </div>
    </section>`;

  // ─── PAGE: SERVICES ───
  pages.services = (hash) => {
    const tab = hash.split('?tab=')[1] || 'lab-testing';
    const tabs = [
      { id: 'lab-testing', icon: 'fa-flask', title: 'Laboratory Testing',
        content: `<h3>Comprehensive Clinical Testing</h3>
        <p>StarLab offers a full range of clinical laboratory tests to support accurate diagnosis and effective treatment planning. Our laboratory is equipped with state-of-the-art analyzers and our team of experienced technologists ensures the highest quality results.</p>
        <h3>Available Test Categories</h3>
        <ul>
          <li><strong>General Chemistry</strong> – Comprehensive metabolic panels, liver function, kidney function, lipids, glucose, and more</li>
          <li><strong>Hematology</strong> – Complete blood counts, differential, reticulocyte counts, and peripheral blood smears</li>
          <li><strong>Coagulation</strong> – PT/INR, aPTT, fibrinogen, and special coagulation studies</li>
          <li><strong>Clinical Microscopy</strong> – Urinalysis, body fluid analysis, and microscopic examination</li>
          <li><strong>Toxicology Testing</strong> – Drug screening, therapeutic drug monitoring, and forensic toxicology</li>
          <li><strong>Therapeutic Drugs</strong> – Medication level monitoring for optimal dosing</li>
          <li><strong>Microbiology</strong> – Bacterial cultures, sensitivity testing, and rapid identification</li>
          <li><strong>Immunology</strong> – Immune function assessment, autoimmune markers, and allergy testing</li>
          <li><strong>Endocrinology</strong> – Thyroid function, hormone levels, and metabolic markers</li>
          <li><strong>UTI Molecular</strong> – Rapid molecular testing for urinary tract infections</li>
        </ul>` },
      { id: 'mobile-phlebotomy', icon: 'fa-syringe', title: 'Mobile Phlebotomy',
        content: `<h3>Professional Blood Draw at Your Location</h3>
        <p>StarLab's mobile phlebotomy service brings professional blood collection directly to patients who cannot visit our drawing station. Our certified phlebotomists are trained to work with all patient types, including elderly, homebound, and pediatric patients.</p>
        <h3>Ideal For</h3>
        <ul>
          <li>Homebound or bedridden patients</li>
          <li>Elderly patients with mobility challenges</li>
          <li>Patients in assisted living or nursing facilities</li>
          <li>Busy professionals who need convenient scheduling</li>
          <li>Pediatric patients who benefit from a familiar environment</li>
          <li>Hospice patients requiring gentle, compassionate care</li>
        </ul>
        <h3>How It Works</h3>
        <p>Contact us to schedule an appointment. Our phlebotomist will arrive at the designated location with all necessary supplies. Specimens are processed with the same urgency and care as in-lab collections.</p>` },
      { id: 'drawing-station', icon: 'fa-hospital', title: 'Drawing Station',
        content: `<h3>Convenient Walk-In Blood Draw</h3>
        <p>Our Franklin Park drawing station provides a comfortable and efficient environment for patients who prefer or need to visit in person. With extended hours and minimal wait times, we make the blood draw experience as smooth as possible.</p>
        <h3>Station Features</h3>
        <ul>
          <li>Comfortable, climate-controlled waiting area</li>
          <li>Experienced, friendly phlebotomy staff</li>
          <li>Minimal wait times – most patients are seen within 15 minutes</li>
          <li>Wheelchair accessible facility</li>
          <li>Parking available on-site</li>
          <li>Walk-ins welcome, appointments also available</li>
        </ul>
        <h3>Location & Hours</h3>
        <p><strong>Address:</strong> 9213 Parklane Ave, Franklin Park, IL 60131</p>
        <p><strong>Hours:</strong> Monday–Friday 7:00 AM–5:00 PM, Saturday 8:00 AM–12:00 PM</p>` },
      { id: 'courier-service', icon: 'fa-truck', title: 'Courier Service',
        content: `<h3>Reliable Specimen Pickup & Delivery</h3>
        <p>StarLab provides dependable courier services for healthcare facilities throughout the Chicagoland area. Our trained couriers ensure that specimens are picked up and delivered safely, maintaining the chain of custody and proper handling conditions at all times.</p>
        <h3>Service Features</h3>
        <ul>
          <li>Same-day pickup and delivery available</li>
          <li>Multiple daily pickup routes across the service area</li>
          <li>GPS-tracked vehicles for real-time monitoring</li>
          <li>Temperature-controlled transport for specimen integrity</li>
          <li>Trained couriers who understand specimen handling requirements</li>
          <li>Flexible scheduling to meet your facility's needs</li>
        </ul>
        <h3>Coverage Area</h3>
        <p>Our courier routes cover Cook County, DuPage County, Lake County (IL), Kane County, Will County, and McHenry County. Custom routes can be arranged for facilities with special requirements.</p>` },
      { id: 'customer-service', icon: 'fa-headset', title: 'Customer Service',
        content: `<h3>Dedicated Support for Your Practice</h3>
        <p>Our customer service team is available around the clock to assist healthcare providers and patients with any questions or concerns. From order inquiries to result interpretation support, we are here to help.</p>
        <h3>Support Services</h3>
        <ul>
          <li><strong>24/7 Phone Support:</strong> (847) 329-7500 or Toll-Free (855) 782-7522</li>
          <li><strong>Fax:</strong> (847) 329-7503</li>
          <li><strong>Email:</strong> info@starlabcorp.com</li>
          <li>Order status inquiries and result notifications</li>
          <li>Billing questions and insurance verification</li>
          <li>Test menu consultation and specimen requirements</li>
          <li>Supply ordering for client facilities</li>
        </ul>` },
      { id: 'specimen-collection', icon: 'fa-vials', title: 'Specimen Collection',
        content: `<h3>Complete Collection Solutions</h3>
        <p>StarLab provides comprehensive specimen collection services and supplies to healthcare facilities. We ensure that every specimen is collected, handled, and transported according to the highest standards of quality and safety.</p>
        <h3>Collection Services</h3>
        <ul>
          <li>On-site specimen collection at healthcare facilities</li>
          <li>Collection supplies and kits provided free of charge</li>
          <li>Proper labeling and handling instructions</li>
          <li>Chain of custody documentation for forensic specimens</li>
          <li>Pediatric and geriatric collection expertise</li>
          <li>Specialty collection services (24-hour urine, etc.)</li>
        </ul>` },
    ];

    const activeTab = tabs.find(t => t.id === tab) || tabs[0];

    return `
    <div class="page-header">
      <div class="container">
        <div class="breadcrumb"><a href="#/">Home</a> <i class="fas fa-chevron-right"></i> <span>Services</span></div>
        <h1>Our Services</h1>
        <p>Comprehensive laboratory solutions for healthcare providers and patients</p>
      </div>
    </div>
    <section class="content-page">
      <div class="container">
        <div class="tabs">
          ${tabs.map(t => `<button class="tab ${t.id === activeTab.id ? 'active' : ''}" onclick="location.hash='#/services?tab=${t.id}'"><i class="fas ${t.icon}"></i> ${t.title}</button>`).join('')}
        </div>
        <div class="content-grid">
          <div class="content-main">
            ${activeTab.content}
          </div>
          <div class="content-sidebar">
            <div class="sidebar-card">
              <h4>Request a Service</h4>
              <p>Ready to get started? Submit a requisition or contact us to learn more about any of our services.</p>
              <a href="#/requisition" class="btn btn-primary btn-block btn-sm"><i class="fas fa-file-medical"></i> Submit Requisition</a>
              <a href="#/contact" class="btn btn-ghost btn-block btn-sm" style="margin-top:8px"><i class="fas fa-phone"></i> Contact Us</a>
            </div>
            <div class="sidebar-card">
              <h4>Contact Information</h4>
              <div class="contact-line"><i class="fas fa-phone"></i> (847) 329-7500</div>
              <div class="contact-line"><i class="fas fa-phone"></i> Toll-Free: (855) 782-7522</div>
              <div class="contact-line"><i class="fas fa-fax"></i> (847) 329-7503</div>
              <div class="contact-line"><i class="fas fa-envelope"></i> info@starlabcorp.com</div>
            </div>
          </div>
        </div>
      </div>
    </section>`;
  };

  // ─── PAGE: REQUISITION ───
  pages.requisition = () => `
    <div class="page-header">
      <div class="container">
        <div class="breadcrumb"><a href="#/">Home</a> <i class="fas fa-chevron-right"></i> <span>Online Requisition</span></div>
        <h1>Online Requisition</h1>
        <p>Submit lab orders online with AI-assisted test suggestions</p>
      </div>
    </div>
    <section class="content-page">
      <div class="container" style="max-width:900px">
        <div class="form-card">
          <div class="form-card-header">
            <h2><i class="fas fa-file-medical" style="color:var(--c-primary)"></i> Lab Order Form</h2>
            <p>Fill in the details below. AI will suggest appropriate tests based on clinical information.</p>
          </div>
          <form id="requisitionForm" onsubmit="return window._submitRequisition(event)">
            <div class="form-section">
              <h3><i class="fas fa-user"></i> Patient Information</h3>
              <div class="form-row">
                <div class="form-group"><label>Patient Full Name <span class="required">*</span></label><input class="form-input" name="patient_name" required></div>
                <div class="form-group"><label>Date of Birth <span class="required">*</span></label><input class="form-input" type="date" name="patient_dob" required></div>
              </div>
              <div class="form-row">
                <div class="form-group"><label>Gender</label>
                  <select class="form-input" name="patient_gender"><option value="">Select...</option><option>Male</option><option>Female</option><option>Other</option></select>
                </div>
                <div class="form-group"><label>Phone</label><input class="form-input" type="tel" name="patient_phone"></div>
              </div>
              <div class="form-group"><label>Address</label><input class="form-input" name="patient_address" placeholder="Street, City, State, ZIP"></div>
            </div>

            <div class="form-section">
              <h3><i class="fas fa-id-card"></i> Insurance Information</h3>
              <div class="form-row">
                <div class="form-group"><label>Insurance Company</label><input class="form-input" name="insurance_company"></div>
                <div class="form-group"><label>Policy/Member ID</label><input class="form-input" name="insurance_id"></div>
              </div>
              <div class="form-group"><label>Group Number</label><input class="form-input" name="insurance_group"></div>
            </div>

            <div class="form-section">
              <h3><i class="fas fa-user-md"></i> Ordering Physician</h3>
              <div class="form-row">
                <div class="form-group"><label>Physician Name <span class="required">*</span></label><input class="form-input" name="ordering_physician" required></div>
                <div class="form-group"><label>NPI Number</label><input class="form-input" name="npi_number" placeholder="10-digit NPI"></div>
              </div>
              <div class="form-group"><label>Facility Name</label><input class="form-input" name="facility_name"></div>
            </div>

            <div class="form-section">
              <h3><i class="fas fa-flask"></i> Tests & Clinical Info</h3>
              <div class="form-group">
                <label>Tests Requested <span class="required">*</span></label>
                <textarea class="form-input" name="tests_requested" rows="3" required placeholder="e.g. CBC, CMP, Lipid Panel, TSH"></textarea>
                <div style="margin-top:8px">
                  <button type="button" class="ai-suggest-btn" onclick="window._suggestTests()" id="aiSuggestBtn"><i class="fas fa-robot"></i> AI Suggest Tests</button>
                  <div class="ai-suggestions" id="aiSuggestions"></div>
                </div>
              </div>
              <div class="form-group">
                <label>Clinical Information / Reason for Testing</label>
                <textarea class="form-input" name="clinical_info" rows="3" placeholder="Brief clinical history or suspected diagnosis..."></textarea>
              </div>
              <div class="form-group">
                <label>Diagnosis Codes (ICD-10)</label>
                <input class="form-input" name="diagnosis_codes" placeholder="e.g. E11.9, I10, J06.9">
                <div style="margin-top:8px">
                  <button type="button" class="ai-suggest-btn" onclick="window._suggestICD()"><i class="fas fa-robot"></i> AI Suggest Codes</button>
                  <div class="ai-suggestions" id="aiICDSuggestions"></div>
                </div>
              </div>
              <div class="form-group">
                <label>Urgency</label>
                <select class="form-input" name="urgency">
                  <option value="routine">Routine</option>
                  <option value="urgent">Urgent</option>
                  <option value="stat">STAT</option>
                </select>
              </div>
            </div>

            <div style="display:flex;gap:12px;justify-content:flex-end">
              <button type="reset" class="btn btn-ghost">Clear Form</button>
              <button type="submit" class="btn btn-primary btn-lg"><i class="fas fa-paper-plane"></i> Submit Requisition</button>
            </div>
          </form>
        </div>
      </div>
    </section>`;

  // ─── PAGE: PORTAL ───
  pages.portal = async () => {
    if (!currentUser) {
      return `
      <div class="page-header">
        <div class="container">
          <div class="breadcrumb"><a href="#/">Home</a> <i class="fas fa-chevron-right"></i> <span>Physician Portal</span></div>
          <h1>Physician Portal</h1>
          <p>Access your orders, results, and account</p>
        </div>
      </div>
      <div class="login-wrap">
        <div class="login-card">
          <div class="login-logo">
            <i class="fas fa-user-md"></i>
            <h2>Physician Login</h2>
            <p>Sign in to access the portal</p>
          </div>
          <div class="login-error" id="portalError"></div>
          <form onsubmit="return window._portalLogin(event)">
            <div class="form-group"><label>Username</label><input class="form-input" id="portalUser" required></div>
            <div class="form-group"><label>Password</label><input class="form-input" type="password" id="portalPass" required></div>
            <button class="btn btn-primary btn-block btn-lg" type="submit"><i class="fas fa-sign-in-alt"></i> Sign In</button>
          </form>
          <p style="margin-top:16px;text-align:center;font-size:.8125rem;color:var(--c-gray-500)">Demo: <strong>jsmith</strong> / <strong>demo123</strong></p>
        </div>
      </div>`;
    }

    let orders = [];
    const endpoint = currentUser.role === 'physician' ? '/portal/orders' : '/lab-orders';
    try { orders = await api(endpoint) || []; } catch {}
    return `
    <div class="page-header">
      <div class="container" style="display:flex;align-items:center;justify-content:space-between">
        <div>
          <h1>Welcome, ${currentUser.first_name || currentUser.username}</h1>
          <p>Physician Portal Dashboard</p>
        </div>
        <button class="btn btn-ghost" style="color:#fff;border-color:rgba(255,255,255,.4)" onclick="window._portalLogout()"><i class="fas fa-sign-out-alt"></i> Sign Out</button>
      </div>
    </div>
    <section class="dash">
      <div class="container">
        <div class="dash-stats">
          <div class="dash-stat"><div class="dash-stat-label">Total Orders</div><div class="dash-stat-value">${orders.length}</div></div>
          <div class="dash-stat"><div class="dash-stat-label">Pending</div><div class="dash-stat-value">${orders.filter(o => o.status === 'pending').length}</div></div>
          <div class="dash-stat"><div class="dash-stat-label">In Progress</div><div class="dash-stat-value">${orders.filter(o => o.status === 'in_progress').length}</div></div>
          <div class="dash-stat"><div class="dash-stat-label">Completed</div><div class="dash-stat-value">${orders.filter(o => o.status === 'completed').length}</div></div>
        </div>
        <div class="dash-panel">
          <div class="dash-panel-header">
            <h2>Your Orders</h2>
            <a href="#/requisition" class="btn btn-primary btn-sm"><i class="fas fa-plus"></i> New Order</a>
          </div>
          ${orders.length === 0 ? '<p style="color:var(--c-gray-500);padding:24px 0">No orders found. Submit a new requisition to get started.</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Order #</th><th>Patient</th><th>Date</th><th>Tests</th><th>Status</th><th>Urgency</th></tr></thead>
              <tbody>
                ${orders.map(o => `
                  <tr>
                    <td><strong>#${o.id}</strong></td>
                    <td>${o.patient_name}</td>
                    <td>${fmtD(o.created_at)}</td>
                    <td>${(o.tests_requested || '').substring(0, 40)}${(o.tests_requested || '').length > 40 ? '...' : ''}</td>
                    <td><span class="badge badge-${o.status}">${o.status}</span></td>
                    <td><span class="badge badge-${o.urgency}">${o.urgency}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>`}
        </div>
      </div>
    </section>`;
  };

  // ─── PAGE: PAY BILL ───
  pages['pay-bill'] = () => `
    <div class="page-header">
      <div class="container">
        <div class="breadcrumb"><a href="#/">Home</a> <i class="fas fa-chevron-right"></i> <span>Pay Bill</span></div>
        <h1>Pay Your Bill</h1>
        <p>Secure online payment for laboratory services</p>
      </div>
    </div>
    <section class="content-page">
      <div class="container" style="max-width:700px">
        <div class="form-card">
          <div class="form-card-header">
            <h2><i class="fas fa-credit-card" style="color:var(--c-primary)"></i> Payment Information</h2>
            <p>Enter your account details and payment information to make a secure payment.</p>
          </div>
          <form onsubmit="return window._submitPayment(event)">
            <div class="form-section">
              <h3><i class="fas fa-user"></i> Account Information</h3>
              <div class="form-row">
                <div class="form-group"><label>First Name <span class="required">*</span></label><input class="form-input" required></div>
                <div class="form-group"><label>Last Name <span class="required">*</span></label><input class="form-input" required></div>
              </div>
              <div class="form-row">
                <div class="form-group"><label>Account / Invoice Number <span class="required">*</span></label><input class="form-input" required placeholder="e.g. SL-2026-001"></div>
                <div class="form-group"><label>Amount <span class="required">*</span></label><input class="form-input" type="number" step="0.01" min="0.01" required placeholder="0.00"></div>
              </div>
            </div>
            <div class="form-section">
              <h3><i class="fas fa-lock"></i> Payment Method</h3>
              <div class="form-group"><label>Card Number <span class="required">*</span></label><input class="form-input" required placeholder="1234 5678 9012 3456" maxlength="19"></div>
              <div class="form-row">
                <div class="form-group"><label>Expiration <span class="required">*</span></label><input class="form-input" required placeholder="MM/YY" maxlength="5"></div>
                <div class="form-group"><label>CVV <span class="required">*</span></label><input class="form-input" type="password" required placeholder="123" maxlength="4"></div>
              </div>
            </div>
            <div style="padding:16px;background:var(--c-gray-50);border-radius:var(--r-md);margin-bottom:20px;font-size:.8125rem;color:var(--c-gray-600)">
              <i class="fas fa-shield-alt" style="color:var(--c-success);margin-right:6px"></i>
              Your payment is processed securely via Stripe. StarLab does not store your card information.
            </div>
            <button class="btn btn-primary btn-lg btn-block" type="submit"><i class="fas fa-lock"></i> Submit Payment</button>
          </form>
        </div>
        <div class="form-card" style="margin-top:24px">
          <div class="form-card-header">
            <h2><i class="fas fa-file-pdf" style="color:var(--c-danger)"></i> Downloadable Forms</h2>
          </div>
          <div style="display:flex;flex-direction:column;gap:12px">
            <a href="/downloads/fillable_lab_form.pdf" target="_blank" class="btn btn-ghost btn-block"><i class="fas fa-download"></i> Fillable Lab Requisition Form (PDF)</a>
            <a href="/downloads/starlab_brochure.pdf" target="_blank" class="btn btn-ghost btn-block"><i class="fas fa-download"></i> StarLab Brochure (PDF)</a>
            <a href="/downloads/COVID-19-Test-Request-Form.pdf" target="_blank" class="btn btn-ghost btn-block"><i class="fas fa-download"></i> COVID-19 Test Request Form (PDF)</a>
          </div>
        </div>
      </div>
    </section>`;

  // ─── PAGE: SUPPORT ───
  pages.support = () => `
    <div class="page-header">
      <div class="container">
        <div class="breadcrumb"><a href="#/">Home</a> <i class="fas fa-chevron-right"></i> <span>Support</span></div>
        <h1>Remote Support</h1>
        <p>Get help with our remote support tools</p>
      </div>
    </div>
    <section class="content-page">
      <div class="container">
        <div class="support-grid">
          <div class="support-card">
            <h3><i class="fas fa-headset"></i> Phone Support</h3>
            <p>Our support team is available 24/7 to assist you with any questions or issues.</p>
            <div class="contact-line"><i class="fas fa-phone"></i> <strong>(847) 329-7500</strong></div>
            <div class="contact-line"><i class="fas fa-phone"></i> Toll-Free: <strong>(855) 782-7522</strong></div>
            <div class="contact-line"><i class="fas fa-fax"></i> Fax: (847) 329-7503</div>
            <div class="contact-line"><i class="fas fa-envelope"></i> info@starlabcorp.com</div>
          </div>
          <div class="support-card">
            <h3><i class="fas fa-desktop"></i> Remote Support Module</h3>
            <p>Download and run our support module to allow a StarLab technician to remotely assist you.</p>
            <a href="/downloads/SLB.exe" class="btn btn-primary btn-block" style="margin-bottom:8px"><i class="fas fa-download"></i> Download Support Module</a>
            <div class="support-steps">
              <div class="support-step"><div class="support-step-num">1</div><div class="support-step-text">Click the download button above</div></div>
              <div class="support-step"><div class="support-step-num">2</div><div class="support-step-text">Run the downloaded file (SLB.exe)</div></div>
              <div class="support-step"><div class="support-step-num">3</div><div class="support-step-text">Provide the ID code to our technician</div></div>
              <div class="support-step"><div class="support-step-num">4</div><div class="support-step-text">Our technician will connect and assist you</div></div>
            </div>
          </div>
          <div class="support-card">
            <h3><i class="fas fa-question-circle"></i> Frequently Asked Questions</h3>
            <div style="display:flex;flex-direction:column;gap:12px">
              <div><strong style="font-size:.875rem">How do I submit a requisition?</strong><p style="font-size:.8125rem;color:var(--c-gray-500);margin-top:4px">Use our <a href="#/requisition">Online Requisition</a> form, or download the PDF form, fill it out, and fax it to (847) 329-7503.</p></div>
              <div><strong style="font-size:.875rem">How do I check order status?</strong><p style="font-size:.8125rem;color:var(--c-gray-500);margin-top:4px">Log in to the <a href="#/portal">Physician Portal</a> to view all your orders and their current status.</p></div>
              <div><strong style="font-size:.875rem">What are your hours?</strong><p style="font-size:.8125rem;color:var(--c-gray-500);margin-top:4px">Monday–Friday 7AM–5PM, Saturday 8AM–12PM. 24/7 phone support is always available.</p></div>
              <div><strong style="font-size:.875rem">How do I pay my bill?</strong><p style="font-size:.8125rem;color:var(--c-gray-500);margin-top:4px">Visit the <a href="#/pay-bill">Pay Bill</a> page for secure online payment.</p></div>
            </div>
          </div>
          <div class="support-card">
            <h3><i class="fas fa-map-marker-alt"></i> Visit Us</h3>
            <p>Our facility and drawing station are located at:</p>
            <div class="contact-line"><i class="fas fa-map-marker-alt"></i> <strong>9213 Parklane Ave</strong></div>
            <div class="contact-line" style="padding-left:24px">Franklin Park, IL 60131</div>
            <p style="margin-top:12px;font-size:.875rem"><strong>Hours:</strong><br>Mon–Fri: 7:00 AM – 5:00 PM<br>Sat: 8:00 AM – 12:00 PM</p>
            <a href="#/contact" class="btn btn-ghost btn-block btn-sm" style="margin-top:12px"><i class="fas fa-map"></i> Get Directions</a>
          </div>
        </div>
      </div>
    </section>`;

  // ─── PAGE: CONTACT ───
  pages.contact = () => `
    <div class="page-header">
      <div class="container">
        <div class="breadcrumb"><a href="#/">Home</a> <i class="fas fa-chevron-right"></i> <span>Contact Us</span></div>
        <h1>Contact Us</h1>
        <p>We're here to help. Reach out to us anytime.</p>
      </div>
    </div>
    <section class="content-page">
      <div class="container">
        <div class="contact-grid">
          <div>
            <h2 style="font-size:1.5rem;font-weight:800;margin-bottom:24px">Get in Touch</h2>
            <div class="contact-info-list">
              <div class="contact-info-item">
                <div class="contact-info-icon"><i class="fas fa-map-marker-alt"></i></div>
                <div class="contact-info-text"><h4>Address</h4><p>9213 Parklane Ave<br>Franklin Park, IL 60131</p></div>
              </div>
              <div class="contact-info-item">
                <div class="contact-info-icon"><i class="fas fa-phone"></i></div>
                <div class="contact-info-text"><h4>Phone</h4><p>(847) 329-7500</p></div>
              </div>
              <div class="contact-info-item">
                <div class="contact-info-icon"><i class="fas fa-phone"></i></div>
                <div class="contact-info-text"><h4>Toll-Free</h4><p>(855) 782-7522</p></div>
              </div>
              <div class="contact-info-item">
                <div class="contact-info-icon"><i class="fas fa-fax"></i></div>
                <div class="contact-info-text"><h4>Fax</h4><p>(847) 329-7503</p></div>
              </div>
              <div class="contact-info-item">
                <div class="contact-info-icon"><i class="fas fa-envelope"></i></div>
                <div class="contact-info-text"><h4>Email</h4><p>info@starlabcorp.com</p></div>
              </div>
              <div class="contact-info-item">
                <div class="contact-info-icon"><i class="fas fa-clock"></i></div>
                <div class="contact-info-text"><h4>Service Hours</h4><p>Mon–Fri: 7:00 AM – 5:00 PM<br>Sat: 8:00 AM – 12:00 PM<br>24/7 Phone Support</p></div>
              </div>
            </div>
          </div>
          <div class="form-card">
            <div class="form-card-header">
              <h2><i class="fas fa-paper-plane" style="color:var(--c-primary)"></i> Send a Message</h2>
              <p>We'll respond as soon as possible.</p>
            </div>
            <form onsubmit="return window._submitContact(event)">
              <div class="form-row">
                <div class="form-group"><label>Name <span class="required">*</span></label><input class="form-input" required></div>
                <div class="form-group"><label>Email <span class="required">*</span></label><input class="form-input" type="email" required></div>
              </div>
              <div class="form-group"><label>Phone</label><input class="form-input" type="tel"></div>
              <div class="form-group"><label>Subject <span class="required">*</span></label><input class="form-input" required></div>
              <div class="form-group"><label>Message <span class="required">*</span></label><textarea class="form-input" rows="5" required></textarea></div>
              <button class="btn btn-primary btn-lg btn-block" type="submit"><i class="fas fa-paper-plane"></i> Send Message</button>
            </form>
          </div>
        </div>
      </div>
    </section>`;

  // ─── PAGE: AREA COVERAGE ───
  pages['area-coverage'] = () => `
    <div class="page-header">
      <div class="container">
        <div class="breadcrumb"><a href="#/">Home</a> <i class="fas fa-chevron-right"></i> <span>Area of Coverage</span></div>
        <h1>Area of Coverage</h1>
        <p>Serving healthcare providers throughout the Chicagoland area</p>
      </div>
    </div>
    <section class="content-page">
      <div class="container">
        <div class="content-grid">
          <div class="content-main">
            <h2>Coverage Area</h2>
            <p>StarLab Corp provides laboratory services, mobile phlebotomy, and courier services throughout the greater Chicagoland area. Our extensive coverage ensures that healthcare providers and patients across six counties have access to our comprehensive testing services.</p>
            <div class="coverage-map">
              <i class="fas fa-map-marked-alt"></i>
              <p style="font-size:1.125rem;font-weight:600;margin-bottom:4px">Interactive Coverage Map</p>
              <p style="font-size:.875rem">Service area spans across 6 Illinois counties</p>
            </div>
            <h3 style="margin-top:32px">Service Availability</h3>
            <p>All services — laboratory testing, mobile phlebotomy, drawing station, courier service, and specimen collection — are available throughout our coverage area. Response times may vary based on location and service type.</p>
          </div>
          <div class="content-sidebar">
            <div class="sidebar-card">
              <h4>Covered Counties</h4>
              <div class="county-list" style="grid-template-columns:1fr;gap:8px">
                ${['Cook County','DuPage County','Lake County (IL)','Kane County','Will County','McHenry County'].map(c =>
                  `<div class="county-item"><i class="fas fa-check-circle"></i><span>${c}</span></div>`
                ).join('')}
              </div>
            </div>
            <div class="sidebar-card">
              <h4>Courier Routes</h4>
              <p>Multiple daily pickup routes operate across all covered counties. Custom routes available for high-volume facilities.</p>
            </div>
            <div class="sidebar-card">
              <h4>Questions About Coverage?</h4>
              <p>Contact us to confirm service availability in your area.</p>
              <a href="#/contact" class="btn btn-primary btn-block btn-sm"><i class="fas fa-phone"></i> Contact Us</a>
            </div>
          </div>
        </div>
      </div>
    </section>`;

  // ─── PAGE: CRM ───
  pages.crm = async () => {
    if (!currentUser) {
      return `
      <div class="page-header">
        <div class="container"><h1>CRM Dashboard</h1><p>Admin access required</p></div>
      </div>
      <div class="login-wrap">
        <div class="login-card">
          <div class="login-logo"><i class="fas fa-lock"></i><h2>Admin Login</h2><p>Sign in to access the CRM</p></div>
          <div class="login-error" id="crmError"></div>
          <form onsubmit="return window._crmLogin(event)">
            <div class="form-group"><label>Username</label><input class="form-input" id="crmUser" required></div>
            <div class="form-group"><label>Password</label><input class="form-input" type="password" id="crmPass" required></div>
            <button class="btn btn-primary btn-block btn-lg" type="submit"><i class="fas fa-sign-in-alt"></i> Sign In</button>
          </form>
          <p style="margin-top:16px;text-align:center;font-size:.8125rem;color:var(--c-gray-500)">Demo: <strong>admin</strong> / <strong>admin123</strong></p>
        </div>
      </div>`;
    }

    let customers = [], orders = [], interactions = [];
    try { customers = await api('/customers') || []; } catch {}
    try { orders = await api('/lab-orders') || []; } catch {}
    try { interactions = await api('/interactions') || []; } catch {}
    const totalRevenue = orders.reduce((s, o) => s + (o.result_value_json ? JSON.parse(o.result_value_json).amount || 0 : 0), 0);

    return `
    <div class="page-header">
      <div class="container" style="display:flex;align-items:center;justify-content:space-between">
        <div><h1>CRM Dashboard</h1><p>Welcome back, ${currentUser.first_name || currentUser.username}</p></div>
        <button class="btn btn-ghost" style="color:#fff;border-color:rgba(255,255,255,.4)" onclick="window._crmLogout()"><i class="fas fa-sign-out-alt"></i> Sign Out</button>
      </div>
    </div>
    <section class="dash">
      <div class="container">
        <div class="dash-stats">
          <div class="dash-stat"><div class="dash-stat-label">Customers</div><div class="dash-stat-value">${customers.length}</div></div>
          <div class="dash-stat"><div class="dash-stat-label">Total Orders</div><div class="dash-stat-value">${orders.length}</div></div>
          <div class="dash-stat"><div class="dash-stat-label">Open Interactions</div><div class="dash-stat-value">${interactions.filter(i => i.status === 'open').length}</div></div>
          <div class="dash-stat"><div class="dash-stat-label">Revenue</div><div class="dash-stat-value">${fmt$(totalRevenue)}</div></div>
        </div>

        <div class="dash-panel">
          <div class="dash-panel-header"><h2>Recent Customers</h2></div>
          ${customers.length === 0 ? '<p style="color:var(--c-gray-500);padding:16px 0">No customers yet.</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>ID</th><th>Name</th><th>Email</th><th>Phone</th><th>Type</th><th>Created</th></tr></thead>
              <tbody>
                ${customers.slice(0, 10).map(c => `
                  <tr>
                    <td>#${c.id}</td>
                    <td><strong>${c.first_name} ${c.last_name}</strong></td>
                    <td>${c.email || '-'}</td>
                    <td>${c.phone || '-'}</td>
                    <td><span class="badge badge-in_progress">${c.customer_type || 'physician'}</span></td>
                    <td>${fmtD(c.created_at)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>`}
        </div>

        <div class="dash-panel">
          <div class="dash-panel-header"><h2>Recent Orders</h2></div>
          ${orders.length === 0 ? '<p style="color:var(--c-gray-500);padding:16px 0">No orders yet.</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>#</th><th>Patient</th><th>Physician</th><th>Tests</th><th>Status</th><th>Date</th></tr></thead>
              <tbody>
                ${orders.slice(0, 10).map(o => `
                  <tr>
                    <td><strong>#${o.id}</strong></td>
                    <td>${o.patient_name}</td>
                    <td>${o.ordering_physician || '-'}</td>
                    <td>${(o.tests_requested || '').substring(0, 30)}...</td>
                    <td><span class="badge badge-${o.status}">${o.status}</span></td>
                    <td>${fmtD(o.created_at)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>`}
        </div>

        <div class="dash-panel">
          <div class="dash-panel-header"><h2>Recent Interactions</h2></div>
          ${interactions.length === 0 ? '<p style="color:var(--c-gray-500);padding:16px 0">No interactions yet.</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>#</th><th>Customer</th><th>Type</th><th>Subject</th><th>Status</th><th>Priority</th></tr></thead>
              <tbody>
                ${interactions.slice(0, 10).map(i => `
                  <tr>
                    <td>#${i.id}</td>
                    <td>Customer #${i.customer_id}</td>
                    <td>${i.type}</td>
                    <td>${i.subject || '-'}</td>
                    <td><span class="badge badge-${i.status}">${i.status}</span></td>
                    <td><span class="badge badge-${i.priority === 'urgent' ? 'stat' : i.priority === 'high' ? 'urgent' : 'routine'}">${i.priority}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>`}
        </div>

        <div class="dash-panel">
          <div class="dash-panel-header"><h2>AI Agents</h2></div>
          <div class="agent-grid">
            <div class="agent-card">
              <div class="agent-card-header"><div class="agent-icon scheduling"><i class="fas fa-calendar-check"></i></div><h3>Scheduling Agent</h3></div>
              <p>Automates appointment scheduling and sends reminders to patients.</p>
              <div class="agent-status"><div class="agent-status-dot active"></div> Active — monitoring appointments</div>
            </div>
            <div class="agent-card">
              <div class="agent-card-header"><div class="agent-icon followup"><i class="fas fa-phone-alt"></i></div><h3>Follow-Up Agent</h3></div>
              <p>Sends follow-up messages to patients and physicians after testing.</p>
              <div class="agent-status"><div class="agent-status-dot active"></div> Active — tracking follow-ups</div>
            </div>
            <div class="agent-card">
              <div class="agent-card-header"><div class="agent-icon analytics"><i class="fas fa-chart-bar"></i></div><h3>Analytics Agent</h3></div>
              <p>Monitors KPIs and generates performance reports automatically.</p>
              <div class="agent-status"><div class="agent-status-dot active"></div> Active — analyzing data</div>
            </div>
            <div class="agent-card">
              <div class="agent-card-header"><div class="agent-icon compliance"><i class="fas fa-shield-alt"></i></div><h3>Compliance Agent</h3></div>
              <p>Ensures regulatory compliance and tracks certification status.</p>
              <div class="agent-status"><div class="agent-status-dot active"></div> Active — monitoring compliance</div>
            </div>
          </div>
          <div style="margin-top:16px;display:flex;gap:8px">
            <button class="btn btn-primary btn-sm" onclick="window._triggerAgent('scheduling')"><i class="fas fa-play"></i> Run Scheduling</button>
            <button class="btn btn-secondary btn-sm" onclick="window._triggerAgent('followup')"><i class="fas fa-play"></i> Run Follow-Up</button>
            <button class="btn btn-ghost btn-sm" onclick="window._triggerAgent('analytics')"><i class="fas fa-play"></i> Run Analytics</button>
          </div>
        </div>
      </div>
    </section>`;
  };

  // ─── PAGE: DEMO ───
  pages.demo = () => `
    <div class="page-header" style="background:linear-gradient(135deg,#0a1628,#0066CC)">
      <div class="container">
        <h1><i class="fas fa-play-circle"></i> Customer Demo Mode</h1>
        <p>Interactive presentation of the StarLab platform for customer pitches</p>
      </div>
    </div>
    <section class="content-page">
      <div class="container" style="max-width:900px">
        <div class="form-card">
          <div class="form-card-header">
            <h2><i class="fas fa-play" style="color:var(--c-primary)"></i> Demo Presentation</h2>
            <p>Walk through each feature of the platform step by step. Click "Start Demo" to begin the guided tour.</p>
          </div>
          <div style="display:flex;gap:12px;margin-bottom:24px;flex-wrap:wrap">
            <button class="btn btn-primary btn-lg" onclick="window._startDemo()"><i class="fas fa-play"></i> Start Demo</button>
            <button class="btn btn-outline btn-lg" onclick="window._nextDemoStep()"><i class="fas fa-arrow-right"></i> Next Step</button>
            <button class="btn btn-ghost btn-lg" onclick="window._prevDemoStep()"><i class="fas fa-arrow-left"></i> Previous</button>
            <button class="btn btn-danger btn-lg" onclick="window._endDemo()"><i class="fas fa-stop"></i> End Demo</button>
          </div>
          <div id="demoCurrentStep" style="padding:20px;background:var(--c-gray-50);border-radius:var(--r-lg);margin-bottom:24px">
            <div style="font-size:.8125rem;font-weight:600;color:var(--c-primary);margin-bottom:4px">Step 1 of ${demoSteps.length}</div>
            <h3 style="margin-bottom:8px">${demoSteps[0].title}</h3>
            <p style="color:var(--c-gray-600)">${demoSteps[0].desc}</p>
          </div>
          <h3 style="margin-bottom:12px">All Demo Steps</h3>
          <div style="display:flex;flex-direction:column;gap:8px">
            ${demoSteps.map((s, i) => `
              <div style="display:flex;align-items:center;gap:12px;padding:12px 16px;background:${i === 0 ? 'var(--c-primary-light)' : 'var(--c-gray-50)'};border-radius:var(--r-md);cursor:pointer;border:1px solid ${i === 0 ? 'var(--c-primary)' : 'var(--c-gray-200)'}" onclick="location.hash='#${s.route}'">
                <div style="width:28px;height:28px;border-radius:50%;background:${i === 0 ? 'var(--c-primary)' : 'var(--c-gray-300)'};color:#fff;display:flex;align-items:center;justify-content:center;font-size:.75rem;font-weight:700;flex-shrink:0">${i + 1}</div>
                <div><div style="font-weight:600;font-size:.9375rem">${s.title}</div><div style="font-size:.8125rem;color:var(--c-gray-500)">${s.desc.substring(0, 80)}...</div></div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="form-card">
          <div class="form-card-header">
            <h2><i class="fas fa-chart-pie" style="color:var(--c-success)"></i> ROI Summary</h2>
            <p>Key metrics demonstrating the value of the StarLab platform</p>
          </div>
          <div class="roi-grid">
            ${demoROIs.map(r => `
              <div class="roi-card">
                <i class="fas ${r.icon}"></i>
                <h4>${r.label}</h4>
                <div class="roi-val">${r.value}</div>
                <p>${r.desc}</p>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    </section>`;

  // ─── AI CHAT WIDGET ───
  function renderAIChat() {
    const existing = $('.ai-chat');
    if (existing) existing.remove();
    const chat = document.createElement('div');
    chat.className = 'ai-chat';
    chat.innerHTML = `
      <div class="ai-chat-box" id="aiChatBox">
        <div class="ai-chat-header">
          <h3><i class="fas fa-robot"></i> StarLab AI Assistant</h3>
          <button onclick="document.getElementById('aiChatBox').classList.remove('open')" style="background:none;border:none;color:#fff;font-size:1.25rem;cursor:pointer">&times;</button>
        </div>
        <div class="ai-chat-messages" id="aiChatMessages">
          <div class="ai-msg ai-msg-bot">Hello! I'm the StarLab AI assistant. I can help you with test information, appointment scheduling, or answer questions about our services. How can I help?</div>
        </div>
        <div class="ai-chat-input">
          <input type="text" id="aiChatInput" placeholder="Ask me anything..." onkeypress="if(event.key==='Enter')window._sendChat()">
          <button onclick="window._sendChat()"><i class="fas fa-paper-plane"></i></button>
        </div>
      </div>
      <button class="ai-chat-toggle" onclick="document.getElementById('aiChatBox').classList.toggle('open')"><i class="fas fa-robot"></i></button>
    `;
    document.body.appendChild(chat);
  }

  // ─── DEMO BANNER ───
  function renderDemoBanner() {
    const b = $('#demo-banner');
    if (!demoMode) { b.innerHTML = ''; b.style.display = 'none'; return; }
    b.style.display = 'block';
    const step = demoSteps[demoStep] || demoSteps[0];
    const progress = ((demoStep + 1) / demoSteps.length * 100).toFixed(0);
    b.innerHTML = `
      <div class="demo-banner">
        <div class="demo-banner-text"><i class="fas fa-play-circle"></i> DEMO MODE — Step ${demoStep + 1}/${demoSteps.length}: ${step.title}</div>
        <div class="demo-banner-controls">
          <button onclick="window._prevDemoStep()"><i class="fas fa-chevron-left"></i> Prev</button>
          <button onclick="window._nextDemoStep()">Next <i class="fas fa-chevron-right"></i></button>
          <button onclick="window._endDemo()"><i class="fas fa-stop"></i> End</button>
        </div>
        <div class="demo-progress"><div class="demo-progress-bar" style="width:${progress}%"></div></div>
      </div>`;
  }

  // ─── NAVIGATION ───
  async function navigate() {
    const hash = location.hash || '#/';
    const route = hash.split('?')[0].replace('#/', '') || 'home';

    // Close mobile nav
    $('#navLinks')?.classList.remove('open');
    $('#navToggle')?.classList.remove('open');

    // Remove AI chat on page change
    $('.ai-chat')?.remove();

    // Render page
    let html = '';
    if (pages[route]) {
      html = typeof pages[route] === 'function' ? await pages[route](hash) : pages[route];
    } else {
      html = `<div class="page-header"><div class="container"><h1>Page Not Found</h1><p>The page you're looking for doesn't exist.</p></div></div>
              <section class="content-page"><div class="container text-center"><a href="#/" class="btn btn-primary">Go Home</a></div></section>`;
    }

    app.innerHTML = html;
    window.scrollTo(0, 0);

    // Update active nav
    $$('.nav-links a').forEach(a => {
      a.classList.toggle('active', a.getAttribute('data-route') === route);
    });

    // Show/hide nav items based on auth
    const adminLink = $('.nav-admin');
    if (adminLink) adminLink.style.display = currentUser && currentUser.role === 'admin' ? '' : 'none';

    // Render AI chat widget (not on CRM/demo/login pages)
    if (!['crm', 'demo', 'portal'].includes(route)) {
      renderAIChat();
    }

    // Render demo banner
    renderDemoBanner();
  }

  // ─── GLOBAL HANDLERS ───
  window._submitRequisition = async (e) => {
    e.preventDefault();
    const form = e.target;
    const fd = new FormData(form);
    const body = Object.fromEntries(fd.entries());
    try {
      await api('/lab-orders', { method: 'POST', body });
      toast('Requisition submitted successfully!');
      form.reset();
    } catch { /* toast already shown */ }
    return false;
  };

  window._suggestTests = async () => {
    const btn = $('#aiSuggestBtn');
    const info = $('textarea[name="clinical_info"]')?.value || '';
    const container = $('#aiSuggestions');
    if (!info) { toast('Enter clinical info first', 'info'); return; }
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Thinking...';
    try {
      const data = await api('/ai/suggest-tests', { method: 'POST', body: { context: info } });
      let suggestions = [];
      if (data.suggestion) {
        suggestions = data.suggestion.split(/[\n,]+/).map(s => s.replace(/^[-*\d.\s]+/, '').trim()).filter(Boolean);
      } else if (data.suggested_tests && Array.isArray(data.suggested_tests)) {
        suggestions = data.suggested_tests;
      }
      container.innerHTML = suggestions.map(s => `<span class="ai-tag" onclick="document.querySelector('textarea[name=tests_requested]').value+=(document.querySelector('textarea[name=tests_requested]').value?', ':'')+this.textContent">${s}</span>`).join('');
    } catch {}
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-robot"></i> AI Suggest Tests';
  };

  window._suggestICD = async () => {
    const info = $('textarea[name="clinical_info"]')?.value || '';
    const container = $('#aiICDSuggestions');
    if (!info) { toast('Enter clinical info first', 'info'); return; }
    try {
      const data = await api('/ai/suggest-tests', { method: 'POST', body: { context: info } });
      const suggestions = (data.suggestion || '').split(/[\n,]+/).map(s => s.replace(/^[-*\s]+/, '').trim()).filter(Boolean);
      container.innerHTML = suggestions.map(s => `<span class="ai-tag" onclick="document.querySelector('input[name=diagnosis_codes]').value+=(document.querySelector('input[name=diagnosis_codes]').value?', ':'')+this.textContent">${s}</span>`).join('');
    } catch {}
  };

  window._portalLogin = async (e) => {
    e.preventDefault();
    const errEl = $('#portalError');
    try {
      await login($('#portalUser').value, $('#portalPass').value);
      navigate();
    } catch { errEl.textContent = 'Invalid credentials'; errEl.classList.add('show'); }
    return false;
  };

  window._portalLogout = () => { logout(); };

  window._crmLogin = async (e) => {
    e.preventDefault();
    const errEl = $('#crmError');
    try {
      await login($('#crmUser').value, $('#crmPass').value);
      if (currentUser.role !== 'admin') { toast('Admin access required', 'error'); logout(); return false; }
      navigate();
    } catch { errEl.textContent = 'Invalid credentials'; errEl.classList.add('show'); }
    return false;
  };

  window._crmLogout = () => { logout(); };

  window._submitPayment = async (e) => {
    e.preventDefault();
    toast('Payment submitted successfully! (Demo mode)');
    e.target.reset();
    return false;
  };

  window._submitContact = async (e) => {
    e.preventDefault();
    toast('Message sent successfully!');
    e.target.reset();
    return false;
  };

  window._sendChat = async () => {
    const input = $('#aiChatInput');
    const msg = input.value.trim();
    if (!msg) return;
    input.value = '';
    const messages = $('#aiChatMessages');
    messages.innerHTML += `<div class="ai-msg ai-msg-user">${msg}</div>`;
    messages.innerHTML += `<div class="ai-msg ai-msg-typing" id="aiTyping"><span></span><span></span><span></span></div>`;
    messages.scrollTop = messages.scrollHeight;
    try {
      const data = await api('/ai/chat', { method: 'POST', body: { message: msg } });
      $('#aiTyping')?.remove();
      messages.innerHTML += `<div class="ai-msg ai-msg-bot">${(data.response || data.reply || 'I can help with that!').replace(/\n/g, '<br>')}</div>`;
    } catch {
      $('#aiTyping')?.remove();
      messages.innerHTML += `<div class="ai-msg ai-msg-bot">I'm here to help! Please try again or call us at (847) 329-7500.</div>`;
    }
    messages.scrollTop = messages.scrollHeight;
  };

  window._startDemo = () => { demoMode = true; demoStep = 0; location.hash = '#/' + demoSteps[0].route.replace('/', ''); renderDemoBanner(); };
  window._nextDemoStep = () => {
    if (!demoMode) { demoMode = true; demoStep = 0; }
    if (demoStep < demoSteps.length - 1) {
      demoStep++;
      location.hash = '#' + demoSteps[demoStep].route;
      renderDemoBanner();
      // Update step display
      const stepEl = $('#demoCurrentStep');
      if (stepEl) {
        const s = demoSteps[demoStep];
        stepEl.innerHTML = `<div style="font-size:.8125rem;font-weight:600;color:var(--c-primary);margin-bottom:4px">Step ${demoStep + 1} of ${demoSteps.length}</div><h3 style="margin-bottom:8px">${s.title}</h3><p style="color:var(--c-gray-600)">${s.desc}</p>`;
      }
    } else { toast('Demo complete!', 'info'); }
  };
  window._prevDemoStep = () => {
    if (demoStep > 0) {
      demoStep--;
      location.hash = '#' + demoSteps[demoStep].route;
      renderDemoBanner();
      const stepEl = $('#demoCurrentStep');
      if (stepEl) {
        const s = demoSteps[demoStep];
        stepEl.innerHTML = `<div style="font-size:.8125rem;font-weight:600;color:var(--c-primary);margin-bottom:4px">Step ${demoStep + 1} of ${demoSteps.length}</div><h3 style="margin-bottom:8px">${s.title}</h3><p style="color:var(--c-gray-600)">${s.desc}</p>`;
      }
    }
  };
  window._endDemo = () => { demoMode = false; demoStep = 0; renderDemoBanner(); toast('Demo ended', 'info'); };

  window._triggerAgent = async (agent) => {
    try {
      await api('/agents/trigger', { method: 'POST', body: { agent_name: agent, action: 'manual_trigger' } });
      toast(`${agent} agent triggered successfully`);
    } catch {}
  };

  // ─── INIT ───
  async function init() {
    await tryRestore();
    window.addEventListener('hashchange', navigate);
    navigate();

    // Navbar scroll effect
    window.addEventListener('scroll', () => {
      $('#nav')?.classList.toggle('scrolled', window.scrollY > 10);
    });

    // Mobile nav toggle
    $('#navToggle')?.addEventListener('click', () => {
      $('#navLinks')?.classList.toggle('open');
      $('#navToggle')?.classList.toggle('open');
    });
  }

  init();
})();
