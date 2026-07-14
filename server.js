const express = require('express');
const Database = require('better-sqlite3');
const cors = require('cors');
const path = require('path');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const http = require('http');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const db = new Database(path.join(__dirname, 'data', 'crm.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ==============================
// TABLE CREATION
// ==============================
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'staff' CHECK(role IN ('admin','physician','staff')),
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    facility_name TEXT,
    npi_number TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    fax TEXT,
    facility_name TEXT,
    address TEXT,
    city TEXT,
    state TEXT DEFAULT 'IL',
    zip TEXT,
    county TEXT,
    physician_name TEXT,
    npi_number TEXT,
    tax_id TEXT,
    customer_type TEXT DEFAULT 'physician',
    notes TEXT,
    portal_access_token TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS interactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    subject TEXT,
    description TEXT,
    status TEXT DEFAULT 'open' CHECK(status IN ('open','in_progress','completed')),
    priority TEXT DEFAULT 'normal' CHECK(priority IN ('normal','high','urgent')),
    assigned_to TEXT,
    follow_up_date DATE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS lab_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER,
    physician_user_id INTEGER,
    patient_name TEXT NOT NULL,
    patient_dob DATE,
    patient_gender TEXT,
    patient_address TEXT,
    patient_phone TEXT,
    patient_ssn TEXT,
    insurance_company TEXT,
    insurance_id TEXT,
    insurance_group TEXT,
    ordering_physician TEXT,
    npi_number TEXT,
    facility_name TEXT,
    diagnosis_codes TEXT,
    tests_requested TEXT,
    clinical_info TEXT,
    urgency TEXT DEFAULT 'routine' CHECK(urgency IN ('routine','urgent','stat')),
    status TEXT DEFAULT 'pending' CHECK(status IN ('pending','in_progress','completed','cancelled')),
    result_notes TEXT,
    result_value_json TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
    FOREIGN KEY (physician_user_id) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS covid_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_name TEXT NOT NULL,
    patient_dob DATE,
    patient_gender TEXT,
    patient_address TEXT,
    patient_phone TEXT,
    patient_email TEXT,
    insurance_company TEXT,
    insurance_id TEXT,
    insurance_group TEXT,
    test_type TEXT DEFAULT 'PCR',
    symptoms TEXT,
    exposure_history TEXT,
    travel_history TEXT,
    ordering_physician TEXT,
    facility_name TEXT,
    status TEXT DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER,
    patient_name TEXT NOT NULL,
    patient_phone TEXT,
    appointment_date DATETIME NOT NULL,
    service_type TEXT NOT NULL,
    location TEXT,
    notes TEXT,
    status TEXT DEFAULT 'scheduled' CHECK(status IN ('scheduled','completed','cancelled')),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER,
    invoice_number TEXT UNIQUE NOT NULL,
    amount REAL NOT NULL,
    tax REAL DEFAULT 0,
    total REAL NOT NULL,
    status TEXT DEFAULT 'pending' CHECK(status IN ('pending','paid','overdue')),
    due_date DATE,
    paid_date DATE,
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS agent_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_name TEXT NOT NULL,
    action TEXT,
    input_summary TEXT,
    output_summary TEXT,
    status TEXT DEFAULT 'running' CHECK(status IN ('running','completed','failed')),
    customer_id INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    title TEXT NOT NULL,
    message TEXT,
    read INTEGER DEFAULT 0,
    type TEXT DEFAULT 'info',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    action TEXT NOT NULL,
    entity_type TEXT,
    entity_id INTEGER,
    details TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  );
`);

// ==============================
// TOKEN STORE (in-memory auth)
// ==============================
const tokenStore = new Map();

// ==============================
// HELPERS
// ==============================
function logAudit(userId, action, entityType, entityId, details) {
  db.prepare('INSERT INTO audit_log (user_id, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?)')
    .run(userId || null, action, entityType || null, entityId || null, details ? JSON.stringify(details) : null);
}

function generateToken() {
  return crypto.randomBytes(48).toString('hex');
}

// ==============================
// AUTH MIDDLEWARE
// ==============================
function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }
  const token = authHeader.split(' ')[1];
  const user = tokenStore.get(token);
  if (!user) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
  req.user = user;
  req.token = token;
  next();
}

function physicianOnly(req, res, next) {
  if (req.user.role !== 'physician') {
    return res.status(403).json({ error: 'Physician access required' });
  }
  next();
}

function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

// ==============================
// SEED DATA
// ==============================
function seedDemoData() {
  const userCount = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  if (userCount > 0) return;

  const salt = bcrypt.genSaltSync(10);
  const demoHash = bcrypt.hashSync('demo123', salt);

  // Create 8 users
  const insertUser = db.prepare(`
    INSERT INTO users (username, password_hash, role, first_name, last_name, email, phone, facility_name, npi_number)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const users = [
    ['admin', bcrypt.hashSync('admin123', salt), 'admin', 'Sarah', 'Mitchell', 'sarah.mitchell@starlab.com', '(312) 555-9000', 'StarLab Corporate', null],
    ['staff1', demoHash, 'staff', 'James', 'Wilson', 'james.wilson@starlab.com', '(312) 555-9001', 'StarLab Corporate', null],
    ['jsmith', demoHash, 'physician', 'John', 'Smith', 'john.smith@chicagoclinic.com', '(312) 555-0101', 'Chicago Family Clinic', '1234567890'],
    ['mgarcia', demoHash, 'physician', 'Maria', 'Garcia', 'maria.garcia@midwesthealth.com', '(847) 555-0202', 'Midwest Health Center', '0987654321'],
    ['rjohnson', demoHash, 'physician', 'Robert', 'Johnson', 'rjohnson@lakecountymed.com', '(847) 555-0303', 'Lake County Medical Group', '1122334455'],
    ['swilliams', demoHash, 'physician', 'Sarah', 'Williams', 'swilliams@nwpeds.com', '(224) 555-0404', 'NW Pediatrics', '5566778899'],
    ['dbrown', demoHash, 'physician', 'David', 'Brown', 'dbrown@kanelab.com', '(630) 555-0505', 'Kane County Lab Services', '9988776655'],
    ['apatel', demoHash, 'physician', 'Anita', 'Patel', 'apatel@dupagemed.com', '(630) 555-0606', 'DuPage Medical Associates', '5544332211'],
  ];

  const insertUserTransaction = db.transaction(() => {
    for (const u of users) {
      insertUser.run(...u);
    }
  });
  insertUserTransaction();

  // Create 15 customers
  const insertCustomer = db.prepare(`
    INSERT INTO customers (first_name, last_name, email, phone, fax, facility_name, address, city, state, zip, county, physician_name, npi_number, tax_id, customer_type, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const customers = [
    ['John', 'Smith', 'john.smith@chicagoclinic.com', '(312) 555-0101', '(312) 555-0102', 'Chicago Family Clinic', '100 N State St Suite 200', 'Chicago', 'IL', '60602', 'Cook', 'Dr. John Smith', '1234567890', '36-7890123', 'physician', 'Primary care physician, high volume. Sends ~50 orders/month.'],
    ['Maria', 'Garcia', 'maria.garcia@midwesthealth.com', '(847) 555-0202', '(847) 555-0203', 'Midwest Health Center', '2500 Golf Rd Suite 150', 'Rolling Meadows', 'IL', '60067', 'Cook', 'Dr. Maria Garcia', '0987654321', '36-8901234', 'physician', 'Internal medicine. Recently onboarded (Q2 2026).'],
    ['Robert', 'Johnson', 'rjohnson@lakecountymed.com', '(847) 555-0303', '(847) 555-0304', 'Lake County Medical Group', '500 W Washington St', 'Waukegan', 'IL', '60085', 'Lake', 'Dr. Robert Johnson', '1122334455', '36-9012345', 'physician', 'Cardiology practice. High-value accounts.'],
    ['Sarah', 'Williams', 'swilliams@nwpeds.com', '(224) 555-0404', '(224) 555-0405', 'NW Pediatrics', '800 Skokie Blvd Suite 300', 'Skokie', 'IL', '60077', 'Cook', 'Dr. Sarah Williams', '5566778899', '36-0123456', 'physician', 'Pediatric specialist. Steady monthly volume.'],
    ['David', 'Brown', 'dbrown@kanelab.com', '(630) 555-0505', '(630) 555-0506', 'Kane County Lab Services', '200 N Kane St', 'Elgin', 'IL', '60120', 'Kane', 'Dr. David Brown', '9988776655', '36-1234567', 'physician', 'Lab director. Processes orders for multiple providers.'],
    ['Anita', 'Patel', 'apatel@dupagemed.com', '(630) 555-0606', '(630) 555-0607', 'DuPage Medical Associates', '1800 N Main St', 'Naperville', 'IL', '60563', 'DuPage', 'Dr. Anita Patel', '5544332211', '36-2345678', 'physician', 'Multi-specialty group. Growing account.'],
    ['Michael', 'Thompson', 'mthompson@willcountyhealth.org', '(815) 555-0707', '(815) 555-0708', 'Will County Health Partners', '300 W Jefferson St', 'Joliet', 'IL', '60432', 'Will', 'Dr. Michael Thompson', '6677889900', '36-3456789', 'physician', 'Community health center. High Medicaid volume.'],
    ['Jennifer', 'Lee', 'jlee@northshoremed.com', '(847) 555-0808', '(847) 555-0809', 'NorthShore Medical Specialists', '1000 Central Ave Suite 400', 'Highland Park', 'IL', '60035', 'Lake', 'Dr. Jennifer Lee', '2233445566', '36-4567890', 'physician', 'Endocrinology practice. Specializes in thyroid and diabetes.'],
    ['Thomas', 'Clark', 'tclark@mchenrycountyclinics.com', '(815) 555-0909', '(815) 555-0910', 'McHenry County Clinics', '4500 W Elm St', 'Crystal Lake', 'IL', '60014', 'McHenry', 'Dr. Thomas Clark', '3344556677', '36-5678901', 'physician', 'Family medicine. Recently expanded to new location.'],
    ['Lisa', 'Anderson', 'lisa.anderson@kendallfamilycare.com', '(630) 555-1010', '(630) 555-1011', 'Kendall Family Care', '550 E Veterans Pkwy', 'Yorkville', 'IL', '60560', 'Kendall', 'Dr. Lisa Anderson', '4455667788', '36-6789012', 'physician', 'Family practice. Small but consistent account.'],
    ['Kevin', 'Martinez', 'kmartinez@stcharlesurgent.com', '(630) 555-1111', '(630) 555-1112', 'St. Charles Urgent Care', '1200 E Main St', 'St. Charles', 'IL', '60174', 'Kane', 'Dr. Kevin Martinez', '5566778890', '36-7890124', 'physician', 'Urgent care. High volume but mostly basic panels.'],
    ['Amanda', 'Robinson', 'arobinson@peoria-specialty.com', '(309) 555-1212', '(309) 555-1213', 'Peoria Specialty Group', '6500 N University St', 'Peoria', 'IL', '61615', 'Peoria', 'Dr. Amanda Robinson', '6677889901', '36-8901235', 'physician', 'Remote account. Courier service 3x/week.'],
    ['Rachel', 'Nguyen', 'rnguyen@rockfordinternal.com', '(815) 555-1313', '(815) 555-1314', 'Rockford Internal Medicine', '2300 N Rockton Ave', 'Rockford', 'IL', '61103', 'Winnebago', 'Dr. Rachel Nguyen', '7788990012', '36-9012346', 'physician', 'Internal medicine. Recently onboarded.'],
    ['Brian', 'Taylor', 'btaylor@springfield-family.com', '(217) 555-1414', '(217) 555-1415', 'Springfield Family Physicians', '3200 S 6th St', 'Springfield', 'IL', '62703', 'Sangamon', 'Dr. Brian Taylor', '8899001123', '36-0123457', 'physician', 'Central IL account. Long-time partner.'],
    ['Catherine', 'Wright', 'cwright@evanstonwomens.com', '(847) 555-1515', '(847) 555-1516', 'Evanston Women\'s Health', '1600 Sherman Ave Suite 500', 'Evanston', 'IL', '60201', 'Cook', 'Dr. Catherine Wright', '9900112234', '36-1234568', 'physician', 'OB/GYN practice. High volume prenatal panels.'],
  ];

  const insertCustomerTransaction = db.transaction(() => {
    for (const c of customers) {
      insertCustomer.run(...c);
    }
  });
  insertCustomerTransaction();

  // Create 25+ interactions
  const insertInteraction = db.prepare(`
    INSERT INTO interactions (customer_id, type, subject, description, status, priority, assigned_to, follow_up_date, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const interactions = [
    [1, 'call', 'Quarterly Review', 'Discussed quarterly testing volumes. Very satisfied with TAT. Plan to add new test panels next quarter.', 'completed', 'normal', 'James Wilson', null, '2026-06-15 10:30:00'],
    [1, 'email', 'New Test Menu', 'Sent updated test menu and pricing for 2026. Dr. Smith interested in expanded lipid panel.', 'completed', 'normal', 'James Wilson', null, '2026-06-20 14:00:00'],
    [2, 'call', 'Onboarding Follow-up', 'Initial onboarding complete. Started receiving specimens. Need to adjust courier pickup time.', 'completed', 'normal', 'Sarah Mitchell', null, '2026-06-10 09:00:00'],
    [2, 'meeting', 'Equipment Setup', 'Reviewed LIS connectivity. EMR integration scheduled for next week.', 'completed', 'high', 'Sarah Mitchell', null, '2026-06-08 13:00:00'],
    [3, 'call', 'Pricing Inquiry', 'Dr. Johnson requesting pricing for comprehensive cardiac panel. Competitor comparison requested.', 'open', 'normal', 'James Wilson', '2026-07-20', '2026-07-01 11:00:00'],
    [3, 'email', 'Cardiac Panel Specs', 'Sent detailed specifications for cardiac biomarker panel. Awaiting feedback.', 'in_progress', 'normal', 'James Wilson', '2026-07-15', '2026-07-02 15:30:00'],
    [4, 'email', 'Supply Request', 'Requested additional pediatric draw tubes and butterfly needles. Order placed.', 'completed', 'normal', 'James Wilson', null, '2026-06-25 10:00:00'],
    [4, 'call', 'Billing Question', 'Question about pediatric panel billing codes. Resolved with updated CPT guide.', 'completed', 'normal', 'Sarah Mitchell', null, '2026-06-28 14:00:00'],
    [5, 'call', 'Contract Renewal', 'Annual contract renewal discussion. Negotiating volume discounts for multi-panel orders.', 'open', 'high', 'Sarah Mitchell', '2026-07-25', '2026-07-05 10:00:00'],
    [5, 'meeting', 'LIS Integration', 'On-site meeting to discuss LIS integration upgrades. Scope defined.', 'in_progress', 'high', 'Sarah Mitchell', '2026-07-18', '2026-07-03 11:00:00'],
    [6, 'call', 'New Test Request', 'Dr. Patel requesting HbA1c and thyroid panel add-ons. Confirmed lab can support.', 'completed', 'normal', 'James Wilson', null, '2026-06-22 09:30:00'],
    [6, 'email', 'Welcome Materials', 'Sent welcome packet and provider portal instructions.', 'completed', 'normal', 'Sarah Mitchell', null, '2026-06-18 16:00:00'],
    [7, 'call', 'Courier Issue', 'Courier missed scheduled pickup. Emergency pickup arranged. Root cause investigation initiated.', 'in_progress', 'urgent', 'James Wilson', '2026-07-12', '2026-07-06 08:00:00'],
    [7, 'email', 'Complaint Follow-up', 'Follow-up on courier complaint. New procedure implemented to prevent recurrence.', 'open', 'high', 'James Wilson', '2026-07-20', '2026-07-07 10:00:00'],
    [8, 'call', 'Test Menu Review', 'Dr. Lee reviewing options for expanded thyroid panel. Discussed T3, T4, TSH reflex testing.', 'completed', 'normal', 'James Wilson', null, '2026-06-30 11:00:00'],
    [8, 'meeting', 'Annual Account Review', 'Annual review meeting. Order volume up 15% YoY. Very positive relationship.', 'completed', 'normal', 'Sarah Mitchell', null, '2026-06-05 10:00:00'],
    [9, 'call', 'New Location Setup', 'Dr. Clark opening second location. Needs duplicate lab supply kit and courier route adjustment.', 'open', 'normal', 'James Wilson', '2026-07-30', '2026-07-08 09:00:00'],
    [9, 'email', 'Supply Order', 'Initial supply order for new location placed. Estimated delivery 3-5 business days.', 'completed', 'normal', 'James Wilson', null, '2026-07-02 14:00:00'],
    [10, 'call', 'Portal Access', 'Dr. Anderson unable to access provider portal. Reset password and provided training.', 'completed', 'normal', 'Sarah Mitchell', null, '2026-06-12 13:00:00'],
    [10, 'email', 'Monthly Statement', 'Sent monthly statement review. Balance current with no outstanding items.', 'completed', 'normal', 'James Wilson', null, '2026-07-01 09:00:00'],
    [11, 'call', 'Urgent Lab Results', 'Requested STAT CBC results for ER patient. Expedited and delivered within 45 minutes.', 'completed', 'urgent', 'James Wilson', null, '2026-07-05 15:00:00'],
    [11, 'email', 'Monthly Volume Report', 'Urgent care volume steady. Average 120 orders/week. Discussed adding rapid flu/RSV panel.', 'in_progress', 'normal', 'James Wilson', '2026-07-19', '2026-07-06 11:00:00'],
    [12, 'call', 'Remote Courier Schedule', 'Discussed optimizing courier schedule for Peoria route. Proposed MWF instead of daily to reduce costs.', 'open', 'normal', 'Sarah Mitchell', '2026-07-22', '2026-07-09 10:00:00'],
    [13, 'email', 'Onboarding', 'Initial onboarding documents sent. Awaiting signed agreements and W-9.', 'in_progress', 'normal', 'James Wilson', '2026-07-16', '2026-07-03 12:00:00'],
    [14, 'call', 'Price Increase Notification', 'Discussed upcoming price adjustment (3.5% increase effective Aug 1). Dr. Taylor understood and will sign new agreement.', 'completed', 'normal', 'Sarah Mitchell', null, '2026-07-02 10:30:00'],
    [15, 'call', 'Prenatal Panel Update', 'Dr. Wright requesting updates to prenatal panel to include NIPT. Evaluating lab capability.', 'open', 'high', 'James Wilson', '2026-07-28', '2026-07-10 09:00:00'],
    [15, 'meeting', 'Women\'s Health Symposium', 'StarLab sponsored Women\'s Health Symposium at Evanston Hospital. Dr. Wright was featured speaker.', 'completed', 'normal', 'Sarah Mitchell', null, '2026-06-20 08:00:00'],
  ];

  const insertInteractionTransaction = db.transaction(() => {
    for (const i of interactions) {
      insertInteraction.run(...i);
    }
  });
  insertInteractionTransaction();

  // Create 20+ lab orders with realistic results
  const insertLabOrder = db.prepare(`
    INSERT INTO lab_orders (customer_id, physician_user_id, patient_name, patient_dob, patient_gender, patient_address, patient_phone, patient_ssn, insurance_company, insurance_id, insurance_group, ordering_physician, npi_number, facility_name, diagnosis_codes, tests_requested, clinical_info, urgency, status, result_notes, result_value_json, created_at, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const labOrders = [
    [1, 3, 'Alice Johnson', '1985-03-15', 'F', '350 N Clark St Chicago IL 60654', '(312) 555-2001', 'XXX-XX-1234', 'Blue Cross', 'BC123456789', 'GRP-001', 'Dr. John Smith', '1234567890', 'Chicago Family Clinic', 'E78.5, E11.9', 'CBC, CMP, HbA1c, Lipid Panel', '45yo female with type 2 diabetes. Routine monitoring. HbA1c goal <7.0.', 'routine', 'completed', 'All results within normal limits. HbA1c improved from 7.8 to 7.1.', '{"CBC_WBC":{"value":6.8,"unit":"K/uL","range":"4.5-11.0","flag":"normal"},"CBC_RBC":{"value":4.8,"unit":"M/uL","range":"4.2-5.4","flag":"normal"},"CBC_HGB":{"value":14.2,"unit":"g/dL","range":"12.0-16.0","flag":"normal"},"CBC_HCT":{"value":42.1,"unit":"%","range":"37.0-47.0","flag":"normal"},"CBC_PLT":{"value":245,"unit":"K/uL","range":"150-400","flag":"normal"},"CMP_GLU":{"value":112,"unit":"mg/dL","range":"70-100","flag":"high"},"CMP_CRE":{"value":0.9,"unit":"mg/dL","range":"0.6-1.2","flag":"normal"},"CMP_BUN":{"value":14,"unit":"mg/dL","range":"7-20","flag":"normal"},"CMP_ALT":{"value":22,"unit":"U/L","range":"7-56","flag":"normal"},"CMP_AST":{"value":18,"unit":"U/L","range":"10-40","flag":"normal"},"HBA1C":{"value":7.1,"unit":"%","range":"<7.0","flag":"borderline"},"LDL":{"value":98,"unit":"mg/dL","range":"<100","flag":"normal"},"HDL":{"value":52,"unit":"mg/dL","range":">40","flag":"normal"},"TRIG":{"value":135,"unit":"mg/dL","range":"<150","flag":"normal"},"TOTAL_CHOL":{"value":185,"unit":"mg/dL","range":"<200","flag":"normal"}}', '2026-06-01 08:30:00', '2026-06-02 10:00:00'],
    [1, 3, 'Robert Miller', '1972-11-22', 'M', '500 Lake Shore Dr Chicago IL 60611', '(312) 555-2002', 'XXX-XX-5678', 'Aetna', 'AE987654321', 'GRP-002', 'Dr. John Smith', '1234567890', 'Chicago Family Clinic', 'I10, E78.0', 'CBC, CMP, Lipid Panel, TSH', '52yo male with hypertension and hypercholesterolemia. Annual physical.', 'routine', 'completed', 'Cholesterol slightly elevated. TSH normal. Continue current management.', '{"CBC_WBC":{"value":7.2,"unit":"K/uL","range":"4.5-11.0","flag":"normal"},"CBC_RBC":{"value":5.1,"unit":"M/uL","range":"4.5-5.5","flag":"normal"},"CBC_HGB":{"value":15.3,"unit":"g/dL","range":"13.5-17.5","flag":"normal"},"CBC_HCT":{"value":45.6,"unit":"%","range":"38.5-50.0","flag":"normal"},"CBC_PLT":{"value":215,"unit":"K/uL","range":"150-400","flag":"normal"},"CMP_GLU":{"value":95,"unit":"mg/dL","range":"70-100","flag":"normal"},"CMP_CRE":{"value":1.0,"unit":"mg/dL","range":"0.7-1.3","flag":"normal"},"LDL":{"value":132,"unit":"mg/dL","range":"<100","flag":"high"},"HDL":{"value":45,"unit":"mg/dL","range":">40","flag":"normal"},"TRIG":{"value":165,"unit":"mg/dL","range":"<150","flag":"high"},"TOTAL_CHOL":{"value":208,"unit":"mg/dL","range":"<200","flag":"high"},"TSH":{"value":2.3,"unit":"uIU/mL","range":"0.4-4.5","flag":"normal"}}', '2026-06-05 09:00:00', '2026-06-06 11:30:00'],
    [2, 4, 'Emily Davis', '1990-07-08', 'F', '1500 N Arlington Hts Rd Arlington Heights IL 60004', '(847) 555-2003', 'XXX-XX-9012', 'United Healthcare', 'UH246813579', 'GRP-003', 'Dr. Maria Garcia', '0987654321', 'Midwest Health Center', 'Z00.00', 'CBC, CMP, Vitamin D, Ferritin', '35yo female. Fatigue and general wellness check.', 'routine', 'completed', 'Vitamin D deficient. Ferritin low. Supplementation recommended.', '{"CBC_WBC":{"value":5.9,"unit":"K/uL","range":"4.5-11.0","flag":"normal"},"CBC_RBC":{"value":4.3,"unit":"M/uL","range":"4.2-5.4","flag":"normal"},"CBC_HGB":{"value":11.8,"unit":"g/dL","range":"12.0-16.0","flag":"low"},"CBC_HCT":{"value":35.2,"unit":"%","range":"37.0-47.0","flag":"low"},"CBC_PLT":{"value":278,"unit":"K/uL","range":"150-400","flag":"normal"},"CMP_GLU":{"value":88,"unit":"mg/dL","range":"70-100","flag":"normal"},"VITD":{"value":18,"unit":"ng/mL","range":"30-100","flag":"low"},"FERRITIN":{"value":15,"unit":"ng/mL","range":"20-200","flag":"low"}}', '2026-06-08 10:00:00', '2026-06-09 14:00:00'],
    [3, 5, 'William Taylor', '1955-04-18', 'M', '800 W Water St Waukegan IL 60085', '(847) 555-2004', 'XXX-XX-3456', 'Medicare', 'MC456123789', 'PART-B', 'Dr. Robert Johnson', '1122334455', 'Lake County Medical Group', 'I25.10, I48.91', 'Comprehensive Cardiac Panel, BNP, Troponin', '70yo male with CAD and atrial fibrillation. Chest discomfort.', 'urgent', 'completed', 'Troponin negative. BNP elevated consistent with CHF. Recommend follow-up.', '{"TROP_I":{"value":0.01,"unit":"ng/mL","range":"<0.04","flag":"normal"},"BNP":{"value":385,"unit":"pg/mL","range":"<100","flag":"high"},"CK_MB":{"value":3.2,"unit":"ng/mL","range":"<5.0","flag":"normal"},"LDL":{"value":78,"unit":"mg/dL","range":"<100","flag":"normal"},"HDL":{"value":38,"unit":"mg/dL","range":">40","flag":"low"},"TRIG":{"value":145,"unit":"mg/dL","range":"<150","flag":"normal"},"TOTAL_CHOL":{"value":152,"unit":"mg/dL","range":"<200","flag":"normal"}}', '2026-06-10 14:30:00', '2026-06-11 09:00:00'],
    [3, 5, 'Margaret White', '1948-09-02', 'F', '1200 N Green Bay Rd Zion IL 60099', '(847) 555-2005', 'XXX-XX-7890', 'Blue Cross', 'BC789012345', 'GRP-004', 'Dr. Robert Johnson', '1122334455', 'Lake County Medical Group', 'I11.9, E78.5', 'Basic Metabolic Panel, Lipid Panel, HbA1c', '77yo female with hypertension and mixed hyperlipidemia.', 'routine', 'in_progress', null, null, '2026-07-08 08:00:00', null],
    [4, 6, 'James Rodriguez', '2019-06-30', 'M', '4500 Oakton St Skokie IL 60076', '(224) 555-2006', 'XXX-XX-1235', 'Blue Cross', 'BC357924681', 'GRP-005', 'Dr. Sarah Williams', '5566778899', 'NW Pediatrics', 'Z00.129', 'Lead, CBC, Iron Panel', '7yo male. Well-child visit. Lead screening due.', 'routine', 'completed', 'Lead level normal. Iron stores adequate. All results satisfactory.', '{"CBC_WBC":{"value":6.5,"unit":"K/uL","range":"5.0-14.5","flag":"normal"},"CBC_RBC":{"value":4.6,"unit":"M/uL","range":"4.0-5.2","flag":"normal"},"CBC_HGB":{"value":12.8,"unit":"g/dL","range":"11.5-14.5","flag":"normal"},"CBC_HCT":{"value":38.1,"unit":"%","range":"34.0-42.0","flag":"normal"},"CBC_PLT":{"value":312,"unit":"K/uL","range":"150-450","flag":"normal"},"LEAD":{"value":2,"unit":"ug/dL","range":"<5","flag":"normal"},"IRON":{"value":82,"unit":"ug/dL","range":"50-120","flag":"normal"},"TIBC":{"value":320,"unit":"ug/dL","range":"250-400","flag":"normal"}}', '2026-06-12 11:00:00', '2026-06-13 10:00:00'],
    [4, 6, 'Sophia Rodriguez', '2021-12-15', 'F', '4500 Oakton St Skokie IL 60076', '(224) 555-2006', 'XXX-XX-1236', 'Blue Cross', 'BC357924682', 'GRP-005', 'Dr. Sarah Williams', '5566778899', 'NW Pediatrics', 'R50.9', 'CBC, CRP, Blood Culture', '4yo female with fever of unknown origin (102.5F for 2 days).', 'stat', 'in_progress', null, null, '2026-07-10 07:30:00', null],
    [5, 7, 'Diane Baker', '1968-01-25', 'F', '700 S 2nd St Geneva IL 60134', '(630) 555-2007', 'XXX-XX-5679', 'Aetna', 'AE123789456', 'GRP-006', 'Dr. David Brown', '9988776655', 'Kane County Lab Services', 'N18.3, E11.9', 'CMP, CBC, HbA1c, Urinalysis', '58yo female with CKD stage 3 and diabetes. Renal function monitoring.', 'routine', 'completed', 'CKD stable. HbA1c slightly elevated at 7.4. Continue current management.', '{"CBC_WBC":{"value":6.1,"unit":"K/uL","range":"4.5-11.0","flag":"normal"},"CBC_RBC":{"value":4.2,"unit":"M/uL","range":"4.2-5.4","flag":"normal"},"CBC_HGB":{"value":11.5,"unit":"g/dL","range":"12.0-16.0","flag":"low"},"CBC_HCT":{"value":34.8,"unit":"%","range":"37.0-47.0","flag":"low"},"CBC_PLT":{"value":225,"unit":"K/uL","range":"150-400","flag":"normal"},"CMP_GLU":{"value":145,"unit":"mg/dL","range":"70-100","flag":"high"},"CMP_CRE":{"value":1.6,"unit":"mg/dL","range":"0.6-1.2","flag":"high"},"CMP_BUN":{"value":32,"unit":"mg/dL","range":"7-20","flag":"high"},"CMP_eGFR":{"value":38,"unit":"mL/min/1.73m2","range":">60","flag":"low"},"HBA1C":{"value":7.4,"unit":"%","range":"<7.0","flag":"high"},"URINE_PROTEIN":{"value":85,"unit":"mg/dL","range":"<15","flag":"high"}}', '2026-06-15 07:00:00', '2026-06-16 12:00:00'],
    [6, 8, 'Kevin Park', '1982-05-10', 'M', '2000 Aurora Ave Naperville IL 60563', '(630) 555-2008', 'XXX-XX-8901', 'United Healthcare', 'UH567891234', 'GRP-007', 'Dr. Anita Patel', '5544332211', 'DuPage Medical Associates', 'E05.0, E03.8', 'TSH, Free T4, Free T3, Thyroid Antibodies', '44yo male with hyperthyroidism symptoms. Follow-up after methimazole adjustment.', 'routine', 'completed', 'TSH suppressed, Free T4 elevated. Suggest adjusting methimazole dosage.', '{"TSH":{"value":0.05,"unit":"uIU/mL","range":"0.4-4.5","flag":"low"},"FREE_T4":{"value":2.2,"unit":"ng/dL","range":"0.8-1.8","flag":"high"},"FREE_T3":{"value":4.8,"unit":"pg/mL","range":"2.0-4.4","flag":"high"},"TPO_AB":{"value":215,"unit":"IU/mL","range":"<35","flag":"high"},"TG_AB":{"value":45,"unit":"IU/mL","range":"<20","flag":"high"}}', '2026-06-18 09:30:00', '2026-06-19 08:00:00'],
    [6, 8, 'Carol Bennett', '1975-08-28', 'F', '850 W 75th St Woodridge IL 60517', '(630) 555-2009', 'XXX-XX-2345', 'Cigna', 'CI456123789', 'GRP-008', 'Dr. Anita Patel', '5544332211', 'DuPage Medical Associates', 'D64.9, E61.1', 'CBC, Ferritin, Vitamin B12, Folate, Iron Panel', '50yo female with fatigue, pallor. Suspect iron deficiency anemia.', 'routine', 'completed', 'Iron deficiency anemia confirmed. B12 borderline. Supplement iron and recheck in 6 weeks.', '{"CBC_WBC":{"value":5.5,"unit":"K/uL","range":"4.5-11.0","flag":"normal"},"CBC_RBC":{"value":3.8,"unit":"M/uL","range":"4.2-5.4","flag":"low"},"CBC_HGB":{"value":10.2,"unit":"g/dL","range":"12.0-16.0","flag":"low"},"CBC_HCT":{"value":31.5,"unit":"%","range":"37.0-47.0","flag":"low"},"CBC_MCV":{"value":78,"unit":"fL","range":"80-100","flag":"low"},"CBC_PLT":{"value":310,"unit":"K/uL","range":"150-400","flag":"normal"},"FERRITIN":{"value":8,"unit":"ng/mL","range":"20-200","flag":"low"},"VITB12":{"value":210,"unit":"pg/mL","range":"200-900","flag":"borderline"},"FOLATE":{"value":12.5,"unit":"ng/mL","range":"3.1-17.5","flag":"normal"},"IRON":{"value":28,"unit":"ug/dL","range":"50-150","flag":"low"},"TIBC":{"value":480,"unit":"ug/dL","range":"250-400","flag":"high"}}', '2026-06-20 10:00:00', '2026-06-21 11:00:00'],
    [7, 3, 'George Harris', '1960-10-05', 'M', '550 N Chicago St Joliet IL 60432', '(815) 555-2010', 'XXX-XX-6789', 'Medicaid', 'MC456789123', 'PART-D', 'Dr. Michael Thompson', '6677889900', 'Will County Health Partners', 'J44.9, R91.1', 'CBC, BNP, CRP, D-Dimer', '65yo male with COPD. Shortness of breath worsening. Rule out heart failure and PE.', 'stat', 'completed', 'BNP elevated. D-dimer negative. Consistent with COPD exacerbation with possible CHF.', '{"CBC_WBC":{"value":11.2,"unit":"K/uL","range":"4.5-11.0","flag":"high"},"CBC_RBC":{"value":5.3,"unit":"M/uL","range":"4.5-5.5","flag":"normal"},"CBC_HGB":{"value":15.8,"unit":"g/dL","range":"13.5-17.5","flag":"normal"},"CBC_HCT":{"value":47.2,"unit":"%","range":"38.5-50.0","flag":"normal"},"CBC_PLT":{"value":198,"unit":"K/uL","range":"150-400","flag":"normal"},"BNP":{"value":220,"unit":"pg/mL","range":"<100","flag":"high"},"CRP":{"value":4.8,"unit":"mg/L","range":"<3.0","flag":"high"},"D_DIMER":{"value":0.35,"unit":"ug/mL","range":"<0.5","flag":"normal"}}', '2026-06-22 15:00:00', '2026-06-23 08:30:00'],
    [7, 3, 'Nancy Foster', '1988-03-12', 'F', '120 Madison St Joliet IL 60435', '(815) 555-2011', 'XXX-XX-0123', 'Blue Cross', 'BC234567890', 'GRP-009', 'Dr. Michael Thompson', '6677889900', 'Will County Health Partners', 'N39.0', 'Urinalysis, Urine Culture, CBC', '38yo female with dysuria and frequency. Suspect UTI.', 'routine', 'completed', 'UTI confirmed. E. coli >100K CFU/mL. Sensitive to nitrofurantoin.', '{"CBC_WBC":{"value":9.8,"unit":"K/uL","range":"4.5-11.0","flag":"normal"},"UA_LEUK":{"value":3,"unit":"/HPF","range":"<5","flag":"normal"},"UA_NITRITE":{"value":"Positive","unit":"","range":"Negative","flag":"abnormal"},"UA_WBC":{"value":25,"unit":"/HPF","range":"<5","flag":"high"},"UA_RBC":{"value":3,"unit":"/HPF","range":"<3","flag":"normal"},"UA_BACTERIA":{"value":"Moderate","unit":"","range":"None","flag":"abnormal"},"UCX_RESULT":{"value":"E. coli >100K CFU/mL","unit":"","range":"<10K CFU/mL","flag":"positive"}}', '2026-06-25 07:45:00', '2026-06-26 12:00:00'],
    [8, 5, 'Patricia Adams', '1965-12-01', 'F', '350 Elm Pl Highland Park IL 60035', '(847) 555-2012', 'XXX-XX-3458', 'Aetna', 'AE789123456', 'GRP-010', 'Dr. Jennifer Lee', '2233445566', 'NorthShore Medical Specialists', 'E10.9, H36.0', 'HbA1c, CMP, Lipid Panel, Microalbumin', '60yo female with type 1 diabetes. Annual retinal exam and diabetic monitoring.', 'routine', 'in_progress', null, null, '2026-07-09 08:30:00', null],
    [9, 3, 'Thomas Gray', '1995-07-22', 'M', '500 Dartmoor Dr Crystal Lake IL 60014', '(815) 555-2013', 'XXX-XX-9013', 'United Healthcare', 'UH345678901', 'GRP-011', 'Dr. Thomas Clark', '3344556677', 'McHenry County Clinics', 'Z11.59, R50.9', 'COVID-19 PCR, CBC, CRP', '30yo male with fever, cough, fatigue. COVID exposure 5 days ago.', 'urgent', 'completed', 'COVID-19 PCR detected. CBC normal. CRP elevated. Advised isolation and symptomatic care.', '{"COVID_PCR":{"value":"Detected","unit":"","range":"Not Detected","flag":"positive"},"CBC_WBC":{"value":7.8,"unit":"K/uL","range":"4.5-11.0","flag":"normal"},"CBC_HGB":{"value":15.1,"unit":"g/dL","range":"13.5-17.5","flag":"normal"},"CBC_PLT":{"value":185,"unit":"K/uL","range":"150-400","flag":"normal"},"CRP":{"value":3.2,"unit":"mg/L","range":"<3.0","flag":"high"}}', '2026-06-28 13:00:00', '2026-06-29 11:00:00'],
    [10, 3, 'Laura Mitchell', '1980-04-14', 'F', '100 W Veterans Pkwy Yorkville IL 60560', '(630) 555-2014', 'XXX-XX-5670', 'Cigna', 'CI789012345', 'GRP-012', 'Dr. Lisa Anderson', '4455667788', 'Kendall Family Care', 'R10.9, K21.9', 'CBC, CMP, Lipase, H Pylori Stool Antigen', '45yo female with epigastric pain, nausea. Evaluate for pancreatitis and H pylori.', 'routine', 'completed', 'Lipase normal. H pylori positive. Endoscopy referral recommended.', '{"CBC_WBC":{"value":8.2,"unit":"K/uL","range":"4.5-11.0","flag":"normal"},"CBC_HGB":{"value":13.5,"unit":"g/dL","range":"12.0-16.0","flag":"normal"},"CBC_PLT":{"value":255,"unit":"K/uL","range":"150-400","flag":"normal"},"CMP_GLU":{"value":102,"unit":"mg/dL","range":"70-100","flag":"high"},"CMP_ALT":{"value":28,"unit":"U/L","range":"7-56","flag":"normal"},"CMP_AST":{"value":22,"unit":"U/L","range":"10-40","flag":"normal"},"LIPASE":{"value":35,"unit":"U/L","range":"13-60","flag":"normal"},"HPYLORI_AG":{"value":"Positive","unit":"","range":"Negative","flag":"positive"}}', '2026-07-01 09:00:00', '2026-07-02 10:00:00'],
    [11, 3, 'Brandon Cooper', '1992-11-08', 'M', '250 W Main St St Charles IL 60174', '(630) 555-2015', 'XXX-XX-8902', 'Blue Cross', 'BC567890123', 'GRP-013', 'Dr. Kevin Martinez', '5566778890', 'St. Charles Urgent Care', 'J02.9, B95.0', 'Rapid Strep Test, CBC, Monospot', '33yo male with severe sore throat, fever, exudates. Evaluate for strep vs mono.', 'urgent', 'completed', 'Rapid Strep positive. CBC WBC elevated with left shift. Group A Strep confirmed.', '{"RAPID_STREP":{"value":"Positive","unit":"","range":"Negative","flag":"positive"},"CBC_WBC":{"value":13.5,"unit":"K/uL","range":"4.5-11.0","flag":"high"},"CBC_NEUT":{"value":78,"unit":"%","range":"40-70","flag":"high"},"CBC_LYMPH":{"value":15,"unit":"%","range":"20-45","flag":"low"},"CBC_HGB":{"value":14.8,"unit":"g/dL","range":"13.5-17.5","flag":"normal"},"MONOSPOT":{"value":"Negative","unit":"","range":"Negative","flag":"normal"}}', '2026-07-03 16:00:00', '2026-07-03 17:30:00'],
    [12, 3, 'Susan Walker', '1970-06-17', 'F', '4500 N Prospect Rd Peoria IL 61615', '(309) 555-2016', 'XXX-XX-1238', 'Medicare', 'MC678901234', 'PART-B', 'Dr. Amanda Robinson', '6677889901', 'Peoria Specialty Group', 'M05.20, M06.9', 'RF, CCP Antibody, ESR, CRP, CBC', '55yo female with joint pain, morning stiffness. Suspect RA.', 'routine', 'pending', null, null, '2026-07-10 12:00:00', null],
    [13, 3, 'Daniel King', '1978-09-30', 'M', '800 N Church St Rockford IL 61103', '(815) 555-2017', 'XXX-XX-9014', 'United Healthcare', 'UH901234567', 'GRP-014', 'Dr. Rachel Nguyen', '7788990012', 'Rockford Internal Medicine', 'R53.83, G47.33', 'CBC, CMP, Vitamin D, B12, Ferritin, TSH, Testosterone', '47yo male with fatigue, low energy, poor sleep. Comprehensive workup.', 'routine', 'pending', null, null, '2026-07-11 07:00:00', null],
    [14, 3, 'Rebecca Scott', '1983-02-14', 'F', '3200 S 6th St Springfield IL 62703', '(217) 555-2018', 'XXX-XX-3459', 'Blue Cross', 'BC678901234', 'GRP-015', 'Dr. Brian Taylor', '8899001123', 'Springfield Family Physicians', 'Z01.30, R10.31', 'CBC, CMP, Lipid Panel, TSH, Vitamin D', '43yo female. Annual physical with right lower quadrant pain.', 'routine', 'in_progress', null, null, '2026-07-12 08:00:00', null],
    [15, 3, 'Megan Foster', '1993-08-20', 'F', '1600 Sherman Ave Evanston IL 60201', '(847) 555-2019', 'XXX-XX-6781', 'Aetna', 'AE012345678', 'GRP-016', 'Dr. Catherine Wright', '9900112234', "Evanston Women's Health", 'Z34.90', 'Prenatal Panel, CBC, CMP, Rubella Ab, Type and Screen', '32yo female, 12 weeks pregnant. Initial prenatal visit.', 'routine', 'completed', 'Prenatal panel normal. Rh positive. Rubella immune. Routine prenatal care recommended.', '{"CBC_WBC":{"value":9.2,"unit":"K/uL","range":"4.5-11.0","flag":"normal"},"CBC_RBC":{"value":4.1,"unit":"M/uL","range":"3.8-5.2","flag":"normal"},"CBC_HGB":{"value":12.5,"unit":"g/dL","range":"11.0-15.0","flag":"normal"},"CBC_HCT":{"value":37.2,"unit":"%","range":"34.0-44.0","flag":"normal"},"CBC_PLT":{"value":235,"unit":"K/uL","range":"150-400","flag":"normal"},"CMP_GLU":{"value":82,"unit":"mg/dL","range":"70-100","flag":"normal"},"CMP_CRE":{"value":0.7,"unit":"mg/dL","range":"0.5-1.0","flag":"normal"},"RUBELLA_AB":{"value":"Positive","unit":"IU/mL","range":">10","flag":"immune"},"BLOOD_TYPE":{"value":"A+","unit":"","range":"","flag":"normal"},"VITD":{"value":32,"unit":"ng/mL","range":"30-100","flag":"normal"}}', '2026-07-06 09:30:00', '2026-07-07 10:30:00'],
    [14, 3, 'Edward Hayes', '1958-11-30', 'M', '1100 W Cook St Springfield IL 62704', '(217) 555-2020', 'XXX-XX-8903', 'Medicare', 'MC789012345', 'PART-B', 'Dr. Brian Taylor', '8899001123', 'Springfield Family Physicians', 'E11.9, N18.31, I10', 'CMP, HbA1c, Urine Microalbumin, Lipid Panel', '67yo male with diabetes, CKD stage 3a, HTN. Quarterly monitoring.', 'routine', 'pending', null, null, '2026-07-13 08:00:00', null],
  ];

  const insertLabOrderTransaction = db.transaction(() => {
    for (const o of labOrders) {
      insertLabOrder.run(...o);
    }
  });
  insertLabOrderTransaction();

  // Create 10+ invoices
  const insertInvoice = db.prepare(`
    INSERT INTO invoices (customer_id, invoice_number, amount, tax, total, status, due_date, paid_date, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const invoices = [
    [1, 'INV-2026-001', 2450.00, 0, 2450.00, 'paid', '2026-01-15', '2026-01-10', 'Jan 2026 - CBC, CMP panels', '2026-01-01 10:00:00'],
    [1, 'INV-2026-002', 3120.50, 0, 3120.50, 'paid', '2026-02-15', '2026-02-12', 'Feb 2026 - Lipid and HbA1c panels', '2026-02-01 10:00:00'],
    [1, 'INV-2026-007', 4100.00, 0, 4100.00, 'pending', '2026-07-15', null, 'Jun 2026 - Multiple test panels', '2026-07-01 10:00:00'],
    [2, 'INV-2026-003', 1875.00, 0, 1875.00, 'paid', '2026-03-20', '2026-03-18', 'Mar 2026 - Initial onboarding orders', '2026-03-05 10:00:00'],
    [3, 'INV-2026-004', 4200.75, 0, 4200.75, 'overdue', '2026-04-30', null, 'Apr 2026 - Cardiac panels - 2nd notice sent', '2026-04-15 10:00:00'],
    [3, 'INV-2026-009', 5600.00, 0, 5600.00, 'overdue', '2026-06-30', null, 'May/Jun 2026 - Comprehensive cardiac panels - 1st notice', '2026-06-01 10:00:00'],
    [4, 'INV-2026-005', 980.25, 0, 980.25, 'pending', '2026-07-30', null, 'Jun 2026 - Pediatric panels', '2026-07-01 10:00:00'],
    [5, 'INV-2026-006', 5500.00, 0, 5500.00, 'paid', '2026-05-30', '2026-05-28', 'May 2026 - Comprehensive lab services', '2026-05-15 10:00:00'],
    [5, 'INV-2026-008', 3200.00, 0, 3200.00, 'pending', '2026-07-20', null, 'Jun 2026 - Reference lab testing', '2026-07-01 10:00:00'],
    [6, 'INV-2026-010', 1950.00, 0, 1950.00, 'paid', '2026-06-20', '2026-06-18', 'May/Jun 2026 - Thyroid and endocrine panels', '2026-06-05 10:00:00'],
    [7, 'INV-2026-011', 2875.00, 0, 2875.00, 'pending', '2026-07-25', null, 'Jun 2026 - Various test panels', '2026-07-01 10:00:00'],
    [8, 'INV-2026-012', 4100.00, 0, 4100.00, 'paid', '2026-06-15', '2026-06-14', 'May/Jun 2026 - Endocrinology panels', '2026-06-01 10:00:00'],
    [9, 'INV-2026-013', 1200.00, 0, 1200.00, 'pending', '2026-08-01', null, 'Jul 2026 - Initial orders at new location', '2026-07-08 10:00:00'],
    [10, 'INV-2026-014', 850.50, 0, 850.50, 'paid', '2026-05-15', '2026-05-14', 'Apr 2026 - Family care panels', '2026-05-01 10:00:00'],
    [15, 'INV-2026-015', 3100.00, 0, 3100.00, 'pending', '2026-07-30', null, 'Jun 2026 - Prenatal and women\'s health panels', '2026-07-01 10:00:00'],
  ];

  const insertInvoiceTransaction = db.transaction(() => {
    for (const i of invoices) {
      insertInvoice.run(...i);
    }
  });
  insertInvoiceTransaction();

  // Create 8+ appointments
  const insertAppointment = db.prepare(`
    INSERT INTO appointments (customer_id, patient_name, patient_phone, appointment_date, service_type, location, notes, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const appointments = [
    [1, 'Alice Johnson', '(312) 555-2001', '2026-07-15 09:00:00', 'Blood Draw', 'Chicago Family Clinic - Room 104', 'Fasting required. Routine lab work.', 'scheduled', '2026-07-10 08:00:00'],
    [2, 'Emily Davis', '(847) 555-2003', '2026-07-15 10:30:00', 'Blood Draw', 'Midwest Health Center - Lab', 'Vitamin D and Ferritin follow-up.', 'scheduled', '2026-07-10 09:00:00'],
    [3, 'William Taylor', '(847) 555-2004', '2026-07-16 08:00:00', 'Cardiac Monitoring', 'Lake County Medical Group - Cardio Suite', 'BNP and Troponin follow-up.', 'scheduled', '2026-07-11 10:00:00'],
    [4, 'James Rodriguez', '(224) 555-2006', '2026-07-14 14:00:00', 'Pediatric Blood Draw', 'NW Pediatrics - Room 5', 'Well-child labs.', 'scheduled', '2026-07-08 10:00:00'],
    [5, 'Diane Baker', '(630) 555-2007', '2026-07-17 07:00:00', 'Blood Draw', 'Kane County Lab Services', 'Fasting. Renal function monitoring.', 'scheduled', '2026-07-12 09:00:00'],
    [10, 'Laura Mitchell', '(630) 555-2014', '2026-07-18 09:30:00', 'Blood Draw', 'Kendall Family Care', 'H pylori treatment follow-up.', 'scheduled', '2026-07-12 10:00:00'],
    [15, 'Megan Foster', '(847) 555-2019', '2026-07-20 10:00:00', 'Prenatal Blood Draw', "Evanston Women's Health - Suite 500", 'Second trimester screening.', 'scheduled', '2026-07-13 08:00:00'],
    [9, 'Thomas Gray', '(815) 555-2013', '2026-06-30 11:00:00', 'Blood Draw', 'McHenry County Clinics', 'COVID follow-up labs.', 'completed', '2026-06-28 13:00:00'],
    [11, 'Brandon Cooper', '(630) 555-2015', '2026-07-04 10:00:00', 'Rapid Testing', 'St. Charles Urgent Care', 'Strep test follow-up.', 'completed', '2026-07-03 16:00:00'],
  ];

  const insertAppointmentTransaction = db.transaction(() => {
    for (const a of appointments) {
      insertAppointment.run(...a);
    }
  });
  insertAppointmentTransaction();

  // Create 5+ agent_logs
  const insertAgentLog = db.prepare(`
    INSERT INTO agent_logs (agent_name, action, input_summary, output_summary, status, customer_id, created_at, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const agentLogs = [
    ['order-processing', 'Process pending orders', '5 pending orders in queue', 'Processed 5 orders: 4 completed, 1 in_progress', 'completed', null, '2026-07-10 06:00:00', '2026-07-10 06:02:30'],
    ['collections', 'Scan overdue invoices', '2 overdue invoices identified', 'Sent payment reminders to Lake County Medical Group ($4200.75 and $5600.00)', 'completed', 3, '2026-07-10 07:00:00', '2026-07-10 07:01:00'],
    ['onboarding', 'Onboard new customer', 'Customer: Rachel Nguyen, Rockford Internal Medicine', 'Created portal account, scheduled intro call for Jul 16, sent welcome email', 'completed', 13, '2026-07-03 14:00:00', '2026-07-03 14:05:00'],
    ['customer-success', 'Analyze customer health', 'Analyzed 15 customers', 'Risk scores generated. Alert: Chicago Family Clinic volume dropping 15% QoQ.', 'completed', 1, '2026-07-11 05:00:00', '2026-07-11 05:03:00'],
    ['compliance', 'Check compliance deadlines', 'CLIA certificates, state licenses', 'All certificates current. Next renewal: Peoria Specialty Group (Sep 2026)', 'completed', null, '2026-07-09 09:00:00', '2026-07-09 09:00:30'],
    ['order-processing', 'Process STAT orders', '1 STAT order from Will County Health Partners', 'Processed and results available within 2 hours', 'completed', 7, '2026-07-10 06:05:00', '2026-07-10 06:10:00'],
    ['collections', 'Weekly collections scan', '3 pending invoices approaching due date', 'Sent friendly reminders to 3 accounts', 'running', null, '2026-07-13 06:00:00', null],
  ];

  const insertAgentLogTransaction = db.transaction(() => {
    for (const a of agentLogs) {
      insertAgentLog.run(...a);
    }
  });
  insertAgentLogTransaction();

  // Create notifications
  const insertNotification = db.prepare(`
    INSERT INTO notifications (user_id, title, message, read, type, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const notifications = [
    [1, 'Welcome to StarLab CRM', 'Your account has been created. You have admin privileges.', 1, 'info', '2026-06-01 00:00:00'],
    [1, 'New Customer Onboarded', 'Rachel Nguyen at Rockford Internal Medicine has been onboarded successfully.', 1, 'success', '2026-07-03 14:05:00'],
    [1, 'Overdue Invoice Alert', 'Lake County Medical Group has 2 overdue invoices totaling $9,800.75.', 0, 'warning', '2026-07-11 08:00:00'],
    [1, 'Order Volume Alert', 'Chicago Family Clinic volume is down 15% compared to last quarter.', 0, 'warning', '2026-07-11 08:00:00'],
    [1, 'Compliance Check Complete', 'All CLIA certificates are current. Next renewal due Sep 2026.', 1, 'info', '2026-07-09 09:00:00'],
    [1, 'New Lab Test Available', 'Advanced Cardiac Panel (ACP) is now available for ordering.', 0, 'info', '2026-07-12 10:00:00'],
    [1, 'Agent: Order Processing', '5 pending orders processed. 4 completed, 1 in progress.', 1, 'success', '2026-07-10 06:02:00'],
    [1, 'Courier Issue Resolved', 'Will County courier issue has been resolved. New pickup schedule implemented.', 0, 'success', '2026-07-08 12:00:00'],
    [2, 'Task Assigned', 'You have been assigned to follow up with Dr. Johnson on cardiac panel pricing.', 0, 'info', '2026-07-01 11:00:00'],
    [2, 'Meeting Reminder', 'LIS Integration meeting with Kane County Lab Services on Jul 18.', 0, 'info', '2026-07-12 09:00:00'],
  ];

  const insertNotificationTransaction = db.transaction(() => {
    for (const n of notifications) {
      insertNotification.run(...n);
    }
  });
  insertNotificationTransaction();

  // Create COVID orders
  const insertCovidOrder = db.prepare(`
    INSERT INTO covid_orders (patient_name, patient_dob, patient_gender, patient_address, patient_phone, patient_email, insurance_company, insurance_id, insurance_group, test_type, symptoms, exposure_history, travel_history, ordering_physician, facility_name, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const covidOrders = [
    ['Thomas Gray', '1995-07-22', 'M', '500 Dartmoor Dr Crystal Lake IL 60014', '(815) 555-2013', 'tgray@email.com', 'United Healthcare', 'UH345678901', 'GRP-011', 'PCR', 'Fever 101F, cough, fatigue, loss of taste', 'Yes - coworker tested positive 5 days ago', 'No recent travel', 'Dr. Thomas Clark', 'McHenry County Clinics', 'completed', '2026-06-28 13:00:00'],
    ['Olivia Parker', '2002-12-05', 'F', '200 College Ave Naperville IL 60540', '(630) 555-2021', 'oparker@student.edu', 'Student Insurance', 'SI567890123', 'STU-001', 'Rapid Antigen', 'Sore throat, congestion, mild fever', 'Yes - roommate symptomatic', 'Campus housing', 'Dr. Anita Patel', 'DuPage Medical Associates', 'completed', '2026-07-02 10:00:00'],
    ['Ethan Moore', '1975-09-18', 'M', '650 W Boughton Rd Bolingbrook IL 60440', '(630) 555-2022', 'emoore@email.com', 'Blue Cross', 'BC890123456', 'GRP-017', 'PCR', 'Shortness of breath, chest tightness, fever', 'Unknown exposure', 'Business trip to Chicago 2 weeks ago', 'Dr. Michael Thompson', 'Will County Health Partners', 'pending', '2026-07-12 14:00:00'],
  ];

  const insertCovidOrderTransaction = db.transaction(() => {
    for (const c of covidOrders) {
      insertCovidOrder.run(...c);
    }
  });
  insertCovidOrderTransaction();

  console.log('Demo data seeded successfully');
}
seedDemoData();

// ==============================
// AUTH ROUTES
// ==============================
app.post('/api/auth/login', (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    const valid = bcrypt.compareSync(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    const token = generateToken();
    const safeUser = { id: user.id, username: user.username, role: user.role, first_name: user.first_name, last_name: user.last_name, email: user.email, phone: user.phone, facility_name: user.facility_name, npi_number: user.npi_number };
    tokenStore.set(token, safeUser);
    logAudit(user.id, 'login', 'user', user.id, { username: user.username });
    res.json({ token, user: safeUser });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/logout', (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      tokenStore.delete(token);
    }
    res.json({ message: 'Logged out' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/auth/me', authMiddleware, (req, res) => {
  res.json(req.user);
});

// ==============================
// CUSTOMERS API
// ==============================
app.get('/api/customers', authMiddleware, (req, res) => {
  try {
    const { search, type, county } = req.query;
    let query = 'SELECT * FROM customers WHERE 1=1';
    const params = [];
    if (search) {
      query += ' AND (first_name LIKE ? OR last_name LIKE ? OR email LIKE ? OR facility_name LIKE ? OR physician_name LIKE ? OR city LIKE ? OR phone LIKE ?)';
      const s = `%${search}%`;
      params.push(s, s, s, s, s, s, s);
    }
    if (type) { query += ' AND customer_type = ?'; params.push(type); }
    if (county) { query += ' AND county = ?'; params.push(county); }
    query += ' ORDER BY created_at DESC';
    res.json(db.prepare(query).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/customers/:id', authMiddleware, (req, res) => {
  try {
    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id);
    if (!customer) return res.status(404).json({ error: 'Not found' });
    customer.interactions = db.prepare('SELECT * FROM interactions WHERE customer_id = ? ORDER BY created_at DESC').all(req.params.id);
    customer.orders = db.prepare('SELECT * FROM lab_orders WHERE customer_id = ? ORDER BY created_at DESC').all(req.params.id);
    customer.invoices = db.prepare('SELECT * FROM invoices WHERE customer_id = ? ORDER BY created_at DESC').all(req.params.id);
    customer.appointments = db.prepare('SELECT * FROM appointments WHERE customer_id = ? ORDER BY appointment_date DESC').all(req.params.id);
    res.json(customer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/customers', authMiddleware, (req, res) => {
  try {
    const { first_name, last_name, email, phone, fax, facility_name, address, city, state, zip, county, physician_name, npi_number, tax_id, customer_type, notes } = req.body;
    if (!first_name || !last_name) return res.status(400).json({ error: 'First and last name required' });
    const result = db.prepare(`
      INSERT INTO customers (first_name, last_name, email, phone, fax, facility_name, address, city, state, zip, county, physician_name, npi_number, tax_id, customer_type, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(first_name, last_name, email, phone, fax, facility_name, address, city, state || 'IL', zip, county, physician_name, npi_number, tax_id, customer_type || 'physician', notes);
    logAudit(req.user.id, 'create', 'customer', result.lastInsertRowid, { first_name, last_name });
    res.json({ id: result.lastInsertRowid, message: 'Customer created' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/customers/:id', authMiddleware, (req, res) => {
  try {
    const fields = ['first_name', 'last_name', 'email', 'phone', 'fax', 'facility_name', 'address', 'city', 'state', 'zip', 'county', 'physician_name', 'npi_number', 'tax_id', 'customer_type', 'notes'];
    const updates = ['updated_at = CURRENT_TIMESTAMP'];
    const params = [];
    for (const f of fields) {
      if (req.body[f] !== undefined) {
        updates.push(`${f} = ?`);
        params.push(req.body[f]);
      }
    }
    if (updates.length === 1) return res.status(400).json({ error: 'No fields to update' });
    params.push(req.params.id);
    db.prepare(`UPDATE customers SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    logAudit(req.user.id, 'update', 'customer', req.params.id, req.body);
    res.json({ message: 'Customer updated' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/customers/:id', authMiddleware, (req, res) => {
  try {
    db.prepare('DELETE FROM customers WHERE id = ?').run(req.params.id);
    logAudit(req.user.id, 'delete', 'customer', req.params.id, {});
    res.json({ message: 'Customer deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================
// INTERACTIONS API
// ==============================
app.get('/api/interactions', authMiddleware, (req, res) => {
  try {
    const { customer_id, status, type, priority } = req.query;
    let query = `SELECT i.*, c.first_name || ' ' || c.last_name as customer_name, c.facility_name
                 FROM interactions i JOIN customers c ON i.customer_id = c.id WHERE 1=1`;
    const params = [];
    if (customer_id) { query += ' AND i.customer_id = ?'; params.push(customer_id); }
    if (status) { query += ' AND i.status = ?'; params.push(status); }
    if (type) { query += ' AND i.type = ?'; params.push(type); }
    if (priority) { query += ' AND i.priority = ?'; params.push(priority); }
    query += ' ORDER BY i.created_at DESC';
    res.json(db.prepare(query).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/interactions', authMiddleware, (req, res) => {
  try {
    const { customer_id, type, subject, description, status, priority, assigned_to, follow_up_date } = req.body;
    if (!customer_id || !type) return res.status(400).json({ error: 'customer_id and type required' });
    const result = db.prepare(`
      INSERT INTO interactions (customer_id, type, subject, description, status, priority, assigned_to, follow_up_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(customer_id, type, subject, description, status || 'open', priority || 'normal', assigned_to, follow_up_date);
    logAudit(req.user.id, 'create', 'interaction', result.lastInsertRowid, { customer_id, type });
    res.json({ id: result.lastInsertRowid, message: 'Interaction created' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/interactions/:id', authMiddleware, (req, res) => {
  try {
    const fields = ['type', 'subject', 'description', 'status', 'priority', 'assigned_to', 'follow_up_date'];
    const updates = [];
    const params = [];
    for (const f of fields) {
      if (req.body[f] !== undefined) {
        updates.push(`${f} = ?`);
        params.push(req.body[f]);
      }
    }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    params.push(req.params.id);
    db.prepare(`UPDATE interactions SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    logAudit(req.user.id, 'update', 'interaction', req.params.id, req.body);
    res.json({ message: 'Interaction updated' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/interactions/:id', authMiddleware, (req, res) => {
  try {
    db.prepare('DELETE FROM interactions WHERE id = ?').run(req.params.id);
    logAudit(req.user.id, 'delete', 'interaction', req.params.id, {});
    res.json({ message: 'Interaction deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================
// LAB ORDERS API
// ==============================
app.get('/api/lab-orders', authMiddleware, (req, res) => {
  try {
    const { status, urgency, customer_id, search } = req.query;
    let query = 'SELECT * FROM lab_orders WHERE 1=1';
    const params = [];
    if (status) { query += ' AND status = ?'; params.push(status); }
    if (urgency) { query += ' AND urgency = ?'; params.push(urgency); }
    if (customer_id) { query += ' AND customer_id = ?'; params.push(customer_id); }
    if (search) {
      query += ' AND (patient_name LIKE ? OR ordering_physician LIKE ? OR tests_requested LIKE ?)';
      const s = `%${search}%`;
      params.push(s, s, s);
    }
    query += ' ORDER BY created_at DESC';
    res.json(db.prepare(query).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/lab-orders/:id', authMiddleware, (req, res) => {
  try {
    const order = db.prepare('SELECT * FROM lab_orders WHERE id = ?').get(req.params.id);
    if (!order) return res.status(404).json({ error: 'Not found' });
    res.json(order);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/lab-orders', authMiddleware, (req, res) => {
  try {
    const { customer_id, physician_user_id, patient_name, patient_dob, patient_gender, patient_address, patient_phone, patient_ssn, insurance_company, insurance_id, insurance_group, ordering_physician, npi_number, facility_name, diagnosis_codes, tests_requested, clinical_info, urgency } = req.body;
    if (!patient_name) return res.status(400).json({ error: 'Patient name required' });
    const result = db.prepare(`
      INSERT INTO lab_orders (customer_id, physician_user_id, patient_name, patient_dob, patient_gender, patient_address, patient_phone, patient_ssn, insurance_company, insurance_id, insurance_group, ordering_physician, npi_number, facility_name, diagnosis_codes, tests_requested, clinical_info, urgency)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(customer_id, physician_user_id || req.user.id, patient_name, patient_dob, patient_gender, patient_address, patient_phone, patient_ssn, insurance_company, insurance_id, insurance_group, ordering_physician, npi_number, facility_name, diagnosis_codes, tests_requested, clinical_info, urgency || 'routine');
    logAudit(req.user.id, 'create', 'lab_order', result.lastInsertRowid, { patient_name });
    res.json({ id: result.lastInsertRowid, message: 'Lab order submitted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/lab-orders/:id', authMiddleware, (req, res) => {
  try {
    const fields = ['customer_id', 'patient_name', 'patient_dob', 'patient_gender', 'patient_address', 'patient_phone', 'patient_ssn', 'insurance_company', 'insurance_id', 'insurance_group', 'ordering_physician', 'npi_number', 'facility_name', 'diagnosis_codes', 'tests_requested', 'clinical_info', 'urgency', 'status', 'result_notes', 'result_value_json', 'completed_at'];
    const updates = [];
    const params = [];
    for (const f of fields) {
      if (req.body[f] !== undefined) {
        updates.push(`${f} = ?`);
        params.push(req.body[f]);
      }
    }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    if (req.body.status === 'completed' && !req.body.completed_at) {
      updates.push('completed_at = CURRENT_TIMESTAMP');
    }
    params.push(req.params.id);
    db.prepare(`UPDATE lab_orders SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    logAudit(req.user.id, 'update', 'lab_order', req.params.id, req.body);
    res.json({ message: 'Order updated' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/lab-orders/:id', authMiddleware, (req, res) => {
  try {
    db.prepare('DELETE FROM lab_orders WHERE id = ?').run(req.params.id);
    logAudit(req.user.id, 'delete', 'lab_order', req.params.id, {});
    res.json({ message: 'Order deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================
// COVID ORDERS API
// ==============================
app.get('/api/covid-orders', authMiddleware, (req, res) => {
  try {
    const { status } = req.query;
    let query = 'SELECT * FROM covid_orders';
    const params = [];
    if (status) { query += ' WHERE status = ?'; params.push(status); }
    query += ' ORDER BY created_at DESC';
    res.json(db.prepare(query).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/covid-orders/:id', authMiddleware, (req, res) => {
  try {
    const order = db.prepare('SELECT * FROM covid_orders WHERE id = ?').get(req.params.id);
    if (!order) return res.status(404).json({ error: 'Not found' });
    res.json(order);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/covid-orders', authMiddleware, (req, res) => {
  try {
    const { patient_name, patient_dob, patient_gender, patient_address, patient_phone, patient_email, insurance_company, insurance_id, insurance_group, test_type, symptoms, exposure_history, travel_history, ordering_physician, facility_name } = req.body;
    if (!patient_name) return res.status(400).json({ error: 'Patient name required' });
    const result = db.prepare(`
      INSERT INTO covid_orders (patient_name, patient_dob, patient_gender, patient_address, patient_phone, patient_email, insurance_company, insurance_id, insurance_group, test_type, symptoms, exposure_history, travel_history, ordering_physician, facility_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(patient_name, patient_dob, patient_gender, patient_address, patient_phone, patient_email, insurance_company, insurance_id, insurance_group, test_type || 'PCR', symptoms, exposure_history, travel_history, ordering_physician, facility_name);
    logAudit(req.user.id, 'create', 'covid_order', result.lastInsertRowid, { patient_name });
    res.json({ id: result.lastInsertRowid, message: 'COVID order created' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/covid-orders/:id', authMiddleware, (req, res) => {
  try {
    const fields = ['patient_name', 'patient_dob', 'patient_gender', 'patient_address', 'patient_phone', 'patient_email', 'insurance_company', 'insurance_id', 'insurance_group', 'test_type', 'symptoms', 'exposure_history', 'travel_history', 'ordering_physician', 'facility_name', 'status'];
    const updates = [];
    const params = [];
    for (const f of fields) {
      if (req.body[f] !== undefined) {
        updates.push(`${f} = ?`);
        params.push(req.body[f]);
      }
    }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    params.push(req.params.id);
    db.prepare(`UPDATE covid_orders SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    logAudit(req.user.id, 'update', 'covid_order', req.params.id, req.body);
    res.json({ message: 'COVID order updated' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================
// APPOINTMENTS API
// ==============================
app.get('/api/appointments', authMiddleware, (req, res) => {
  try {
    const { date, status, start_date, end_date } = req.query;
    let query = `SELECT a.*, c.first_name || ' ' || c.last_name as customer_name, c.facility_name
                 FROM appointments a LEFT JOIN customers c ON a.customer_id = c.id WHERE 1=1`;
    const params = [];
    if (date) { query += ' AND DATE(a.appointment_date) = ?'; params.push(date); }
    if (status) { query += ' AND a.status = ?'; params.push(status); }
    if (start_date) { query += ' AND a.appointment_date >= ?'; params.push(start_date); }
    if (end_date) { query += ' AND a.appointment_date <= ?'; params.push(end_date); }
    query += ' ORDER BY a.appointment_date ASC';
    res.json(db.prepare(query).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/appointments/:id', authMiddleware, (req, res) => {
  try {
    const appointment = db.prepare(`
      SELECT a.*, c.first_name || ' ' || c.last_name as customer_name, c.facility_name
      FROM appointments a LEFT JOIN customers c ON a.customer_id = c.id WHERE a.id = ?
    `).get(req.params.id);
    if (!appointment) return res.status(404).json({ error: 'Not found' });
    res.json(appointment);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/appointments', authMiddleware, (req, res) => {
  try {
    const { customer_id, patient_name, patient_phone, appointment_date, service_type, location, notes } = req.body;
    if (!patient_name || !appointment_date || !service_type) return res.status(400).json({ error: 'patient_name, appointment_date, and service_type required' });
    const result = db.prepare(`
      INSERT INTO appointments (customer_id, patient_name, patient_phone, appointment_date, service_type, location, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(customer_id, patient_name, patient_phone, appointment_date, service_type, location, notes);
    logAudit(req.user.id, 'create', 'appointment', result.lastInsertRowid, { patient_name, appointment_date });
    res.json({ id: result.lastInsertRowid, message: 'Appointment scheduled' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/appointments/:id', authMiddleware, (req, res) => {
  try {
    const fields = ['customer_id', 'patient_name', 'patient_phone', 'appointment_date', 'service_type', 'location', 'notes', 'status'];
    const updates = [];
    const params = [];
    for (const f of fields) {
      if (req.body[f] !== undefined) {
        updates.push(`${f} = ?`);
        params.push(req.body[f]);
      }
    }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    params.push(req.params.id);
    db.prepare(`UPDATE appointments SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    logAudit(req.user.id, 'update', 'appointment', req.params.id, req.body);
    res.json({ message: 'Appointment updated' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================
// INVOICES API
// ==============================
app.get('/api/invoices', authMiddleware, (req, res) => {
  try {
    const { status, customer_id } = req.query;
    let query = `SELECT inv.*, c.first_name || ' ' || c.last_name as customer_name, c.facility_name
                 FROM invoices inv JOIN customers c ON inv.customer_id = c.id WHERE 1=1`;
    const params = [];
    if (status) { query += ' AND inv.status = ?'; params.push(status); }
    if (customer_id) { query += ' AND inv.customer_id = ?'; params.push(customer_id); }
    query += ' ORDER BY inv.created_at DESC';
    res.json(db.prepare(query).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/invoices/:id', authMiddleware, (req, res) => {
  try {
    const invoice = db.prepare(`
      SELECT inv.*, c.first_name || ' ' || c.last_name as customer_name, c.facility_name
      FROM invoices inv JOIN customers c ON inv.customer_id = c.id WHERE inv.id = ?
    `).get(req.params.id);
    if (!invoice) return res.status(404).json({ error: 'Not found' });
    res.json(invoice);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/invoices', authMiddleware, (req, res) => {
  try {
    const { customer_id, invoice_number, amount, tax, total, due_date, notes } = req.body;
    if (!customer_id || !invoice_number || amount === undefined) return res.status(400).json({ error: 'customer_id, invoice_number, and amount required' });
    const totalAmount = total !== undefined ? total : (amount + (tax || 0));
    const result = db.prepare(`
      INSERT INTO invoices (customer_id, invoice_number, amount, tax, total, due_date, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(customer_id, invoice_number, amount, tax || 0, totalAmount, due_date, notes);
    logAudit(req.user.id, 'create', 'invoice', result.lastInsertRowid, { invoice_number });
    res.json({ id: result.lastInsertRowid, message: 'Invoice created' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/invoices/:id', authMiddleware, (req, res) => {
  try {
    const fields = ['customer_id', 'invoice_number', 'amount', 'tax', 'total', 'status', 'due_date', 'paid_date', 'notes'];
    const updates = [];
    const params = [];
    for (const f of fields) {
      if (req.body[f] !== undefined) {
        updates.push(`${f} = ?`);
        params.push(req.body[f]);
      }
    }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    params.push(req.params.id);
    db.prepare(`UPDATE invoices SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    logAudit(req.user.id, 'update', 'invoice', req.params.id, req.body);
    res.json({ message: 'Invoice updated' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================
// NOTIFICATIONS API
// ==============================
app.get('/api/notifications', authMiddleware, (req, res) => {
  try {
    const notifications = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id);
    const unreadCount = db.prepare('SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).c;
    res.json({ notifications, unreadCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/notifications/:id/read', authMiddleware, (req, res) => {
  try {
    db.prepare('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
    res.json({ message: 'Notification marked as read' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/notifications/mark-all-read', authMiddleware, (req, res) => {
  try {
    db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0').run(req.user.id);
    res.json({ message: 'All notifications marked as read' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================
// AUDIT LOG API
// ==============================
app.get('/api/audit-log', authMiddleware, (req, res) => {
  try {
    const { user_id, action, entity_type, limit } = req.query;
    let query = `SELECT a.*, u.first_name || ' ' || u.last_name as user_name
                 FROM audit_log a LEFT JOIN users u ON a.user_id = u.id WHERE 1=1`;
    const params = [];
    if (user_id) { query += ' AND a.user_id = ?'; params.push(user_id); }
    if (action) { query += ' AND a.action = ?'; params.push(action); }
    if (entity_type) { query += ' AND a.entity_type = ?'; params.push(entity_type); }
    query += ' ORDER BY a.created_at DESC';
    if (limit) { query += ' LIMIT ?'; params.push(parseInt(limit)); }
    res.json(db.prepare(query).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================
// DASHBOARD API
// ==============================
app.get('/api/dashboard', authMiddleware, (req, res) => {
  try {
    const totalCustomers = db.prepare('SELECT COUNT(*) as c FROM customers').get().c;
    const totalOrders = db.prepare('SELECT COUNT(*) as c FROM lab_orders').get().c;
    const openInteractions = db.prepare("SELECT COUNT(*) as c FROM interactions WHERE status != 'completed'").get().c;
    const pendingInvoices = db.prepare("SELECT COUNT(*) as c FROM invoices WHERE status IN ('pending', 'overdue')").get().c;
    const totalRevenue = db.prepare("SELECT COALESCE(SUM(total), 0) as t FROM invoices WHERE status = 'paid'").get().t;
    const overdueAmount = db.prepare("SELECT COALESCE(SUM(total), 0) as t FROM invoices WHERE status = 'overdue'").get().t;
    const upcomingAppointments = db.prepare("SELECT COUNT(*) as c FROM appointments WHERE status = 'scheduled' AND appointment_date >= DATE('now')").get().c;

    const ordersByStatus = db.prepare("SELECT status, COUNT(*) as count FROM lab_orders GROUP BY status").all();

    const revenueByMonth = db.prepare(`
      SELECT strftime('%Y-%m', created_at) as month, SUM(total) as revenue
      FROM invoices WHERE status = 'paid'
      GROUP BY month ORDER BY month DESC LIMIT 6
    `).all();

    const topCustomers = db.prepare(`
      SELECT c.id, c.first_name, c.last_name, c.facility_name, COUNT(lo.id) as order_count
      FROM customers c LEFT JOIN lab_orders lo ON c.id = lo.customer_id
      GROUP BY c.id ORDER BY order_count DESC LIMIT 5
    `).all();

    const recentOrders = db.prepare('SELECT id, patient_name, tests_requested, status, created_at FROM lab_orders ORDER BY created_at DESC LIMIT 5').all();
    const recentInteractions = db.prepare(`
      SELECT i.*, c.first_name || ' ' || c.last_name as customer_name
      FROM interactions i JOIN customers c ON i.customer_id = c.id ORDER BY i.created_at DESC LIMIT 5
    `).all();

    res.json({
      totalCustomers, totalOrders, openInteractions, pendingInvoices,
      totalRevenue, overdueAmount, upcomingAppointments,
      ordersByStatus, revenueByMonth, topCustomers,
      recentOrders, recentInteractions
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================
// AI/AGENT APIS
// ==============================
function callOllama(prompt, systemPrompt) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify({
      model: 'qwen2.5:1.5b',
      prompt: prompt,
      system: systemPrompt || 'You are a medical laboratory assistant. Provide accurate, helpful responses.',
      stream: false,
      options: { temperature: 0.1, max_tokens: 1024 }
    });
    const options = {
      hostname: 'localhost',
      port: 11434,
      path: '/api/generate',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(postData) }
    };
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve(parsed.response || 'No response');
        } catch (e) {
          reject(new Error('Failed to parse Ollama response: ' + data.substring(0, 200)));
        }
      });
    });
    req.on('error', (err) => { reject(err); });
    req.write(postData);
    req.end();
  });
}

app.post('/api/ai/suggest-tests', authMiddleware, async (req, res) => {
  try {
    const { context, symptoms, patient_info } = req.body;
    const input = context || symptoms;
    if (!input) return res.status(400).json({ error: 'Context/symptoms required', suggestion: 'CBC, CMP, Lipid Panel, TSH' });
    const prompt = `Given the following clinical information: "${input}" and patient info: "${patient_info || 'Not provided'}", suggest appropriate lab tests. Return response as JSON with keys: suggested_tests (array of test names), reasoning (string explaining why each test), icd_codes (array of ICD-10 codes), and suggestion (comma-separated list of test names for quick display).`;
    const response = await callOllama(prompt, 'You are a medical laboratory specialist. Suggest relevant lab tests based on clinical information. Return ONLY valid JSON.');
    let parsed;
    try {
      parsed = JSON.parse(response);
    } catch (e) {
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0]);
      } else {
        parsed = { suggested_tests: [], reasoning: response, icd_codes: [] };
      }
    }
    res.json(parsed);
  } catch (err) {
    res.status(500).json({ error: err.message, fallback: true, suggestion: 'CBC, CMP, Lipid Panel, TSH, HbA1c, Urinalysis', suggested_tests: ['CBC', 'CMP', 'Lipid Panel', 'TSH', 'HbA1c', 'Urinalysis'], reasoning: 'Ollama unavailable. Basic screening tests recommended.', icd_codes: ['Z00.00'] });
  }
});

app.post('/api/ai/analyze-results', authMiddleware, async (req, res) => {
  try {
    const { test_name, result_value, reference_range } = req.body;
    if (!test_name || !result_value) return res.status(400).json({ error: 'test_name and result_value required' });
    const prompt = `Analyze this lab result: Test: ${test_name}, Value: ${result_value}, Reference Range: ${reference_range || 'Not provided'}. Provide clinical interpretation. Return JSON with keys: interpretation (string), flags (array of strings noting any abnormal flags), recommendations (array of strings).`;
    const response = await callOllama(prompt, 'You are a clinical pathologist. Analyze lab results and provide interpretations. Return ONLY valid JSON.');
    let parsed;
    try {
      parsed = JSON.parse(response);
    } catch (e) {
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0]);
      } else {
        parsed = { interpretation: response, flags: [], recommendations: [] };
      }
    }
    res.json(parsed);
  } catch (err) {
    res.status(500).json({ error: err.message, fallback: { interpretation: 'Unable to analyze at this time.', flags: [], recommendations: ['Consult with a physician for interpretation.'] } });
  }
});

app.post('/api/ai/parse-requisition', authMiddleware, async (req, res) => {
  try {
    const { raw_text } = req.body;
    if (!raw_text) return res.status(400).json({ error: 'raw_text required' });
    const prompt = `Parse the following medical requisition form text and extract structured data. Return JSON with keys: patient_name, physician, tests (array), diagnosis_codes (array), facility_name, notes.\n\nRaw text: "${raw_text}"`;
    const response = await callOllama(prompt, 'You are an OCR data extraction system for medical forms. Extract structured data from unstructured text. Return ONLY valid JSON.');
    let parsed;
    try {
      parsed = JSON.parse(response);
    } catch (e) {
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0]);
      } else {
        parsed = { patient_name: '', physician: '', tests: [], diagnosis_codes: [], facility_name: '', notes: response };
      }
    }
    res.json(parsed);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================
// AGENT STATUS & LOGS
// ==============================

app.post('/api/ai/chat', authMiddleware, async (req, res) => {
  try {
    const { message } = req.body;
    if (!message) return res.status(400).json({ error: 'Message required' });
    const systemPrompt = `You are the StarLab AI assistant. StarLab Corp is a clinical laboratory at 9213 Parklane Ave, Franklin Park, IL 60131. Phone: (847) 329-7500, Toll-Free: (855) 782-7522, Fax: (847) 329-7503, Email: info@starlabcorp.com. Hours: Mon-Fri 7AM-5PM, Sat 8AM-12PM. Services include: laboratory testing, mobile phlebotomy, drawing station, courier service, customer service, specimen collection. Counties served: Cook, DuPage, Lake IL, Kane, Will, McHenry. Be helpful, concise, and professional. Do not make up information not related to StarLab.`;
    const response = await callOllama(message, systemPrompt);
    res.json({ response, reply: response });
  } catch (err) {
    res.json({ response: 'I apologize, but I am temporarily unable to process your request. Please call us at (847) 329-7500 for immediate assistance.', reply: 'I apologize, but I am temporarily unable to process your request. Please call us at (847) 329-7500 for immediate assistance.' });
  }
});

app.get('/api/agents/status', authMiddleware, (req, res) => {
  try {
    const agents = db.prepare(`
      SELECT agent_name, status, COUNT(*) as run_count, MAX(created_at) as last_run
      FROM agent_logs GROUP BY agent_name
    `).all();
    const recentLogs = db.prepare('SELECT * FROM agent_logs ORDER BY created_at DESC LIMIT 10').all();
    res.json({ agents, recentLogs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/agents/trigger', authMiddleware, (req, res) => {
  try {
    const { agent_name, params } = req.body;
    if (!agent_name) return res.status(400).json({ error: 'agent_name required' });
    const logId = db.prepare(`
      INSERT INTO agent_logs (agent_name, action, input_summary, status)
      VALUES (?, 'triggered', ?, 'running')
    `).run(agent_name, JSON.stringify(params || {}));
    res.json({ id: logId.lastInsertRowid, message: `Agent ${agent_name} triggered`, agent_name, params });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/agents/logs', authMiddleware, (req, res) => {
  try {
    const { agent_name, status, limit } = req.query;
    let query = 'SELECT * FROM agent_logs WHERE 1=1';
    const params = [];
    if (agent_name) { query += ' AND agent_name = ?'; params.push(agent_name); }
    if (status) { query += ' AND status = ?'; params.push(status); }
    query += ' ORDER BY created_at DESC';
    if (limit) { query += ' LIMIT ?'; params.push(parseInt(limit || '50')); }
    res.json(db.prepare(query).all(...params));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================
// AGENT SIMULATION APIS
// ==============================
app.post('/api/agents/order-processing', authMiddleware, (req, res) => {
  try {
    const { order_id } = req.body;
    if (!order_id) {
      // Process all pending orders
      const pendingOrders = db.prepare("SELECT * FROM lab_orders WHERE status = 'pending'").all();
      const results = [];
      const now = new Date().toISOString();
      for (const order of pendingOrders) {
        db.prepare("UPDATE lab_orders SET status = 'in_progress' WHERE id = ?").run(order.id);
        db.prepare("UPDATE lab_orders SET status = 'completed', completed_at = ? WHERE id = ?").run(now, order.id);
        db.prepare(`
          INSERT INTO agent_logs (agent_name, action, input_summary, output_summary, status, customer_id, created_at, completed_at)
          VALUES ('order-processing', 'process_order', ?, ?, 'completed', ?, ?, ?)
        `).run(`Order #${order.id}: ${order.patient_name} - ${order.tests_requested}`, `Processed and completed. Results available.`, order.customer_id, now, now);
        results.push({ id: order.id, patient_name: order.patient_name, status: 'completed' });
      }
      const logId = db.prepare(`
        INSERT INTO agent_logs (agent_name, action, input_summary, output_summary, status, completed_at)
        VALUES ('order-processing', 'batch_process', ?, ?, 'completed', ?)
      `).run(`Processed ${pendingOrders.length} pending orders`, `Completed ${results.length} orders`, now);
      return res.json({ message: `Processed ${results.length} orders`, orders_processed: results.length, details: results, log_id: logId.lastInsertRowid });
    }
    const order = db.prepare('SELECT * FROM lab_orders WHERE id = ?').get(order_id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    const now = new Date().toISOString();
    db.prepare("UPDATE lab_orders SET status = 'in_progress' WHERE id = ?").run(order_id);
    db.prepare("UPDATE lab_orders SET status = 'completed', completed_at = ? WHERE id = ?").run(now, order_id);
    db.prepare(`
      INSERT INTO agent_logs (agent_name, action, input_summary, output_summary, status, customer_id, created_at, completed_at)
      VALUES ('order-processing', 'process_order', ?, ?, 'completed', ?, ?, ?)
    `).run(`Order #${order.id}: ${order.patient_name} - ${order.tests_requested}`, `Processed successfully. Order status set to completed.`, order.customer_id, now, now);
    res.json({ message: 'Order processed', order_id: order.id, status: 'completed' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/agents/collections', authMiddleware, (req, res) => {
  try {
    const overdueInvoices = db.prepare(`
      SELECT inv.*, c.first_name || ' ' || c.last_name as customer_name, c.facility_name
      FROM invoices inv JOIN customers c ON inv.customer_id = c.id
      WHERE inv.status = 'overdue'
    `).all();
    const actions = [];
    const now = new Date().toISOString();
    for (const inv of overdueInvoices) {
      const action = `Sent payment reminder for ${inv.invoice_number} ($${inv.total.toFixed(2)}) to ${inv.facility_name}. Due date was ${inv.due_date}.`;
      actions.push(action);
      db.prepare(`
        INSERT INTO agent_logs (agent_name, action, input_summary, output_summary, status, customer_id, created_at, completed_at)
        VALUES ('collections', 'send_reminder', ?, ?, 'completed', ?, ?, ?)
      `).run(`Invoice ${inv.invoice_number}: $${inv.total} overdue`, action, inv.customer_id, now, now);
      db.prepare(`
        INSERT INTO notifications (user_id, title, message, type, created_at)
        VALUES (?, ?, ?, 'warning', ?)
      `).run(1, `Collection Action: ${inv.facility_name}`, action, now);
    }
    const logId = db.prepare(`
      INSERT INTO agent_logs (agent_name, action, input_summary, output_summary, status, completed_at)
      VALUES ('collections', 'scan_overdue', ?, ?, 'completed', ?)
    `).run(`Scanned ${overdueInvoices.length} overdue invoices`, `Generated ${actions.length} collection actions`, now);
    res.json({ message: `Processed ${overdueInvoices.length} overdue invoices`, actions, log_id: logId.lastInsertRowid });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/agents/onboarding', authMiddleware, (req, res) => {
  try {
    const { customer_id } = req.body;
    if (!customer_id) return res.status(400).json({ error: 'customer_id required' });
    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(customer_id);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });
    const now = new Date().toISOString();
    const steps = [];

    // Step 1: Create portal account
    const token = generateToken();
    db.prepare('UPDATE customers SET portal_access_token = ? WHERE id = ?').run(token, customer_id);
    steps.push(`Portal account created for ${customer.first_name} ${customer.last_name} at ${customer.facility_name}`);

    // Step 2: Schedule intro call
    const introDate = new Date();
    introDate.setDate(introDate.getDate() + 3);
    const introDateStr = introDate.toISOString().slice(0, 10) + ' 10:00:00';
    db.prepare(`
      INSERT INTO appointments (customer_id, patient_name, appointment_date, service_type, location, notes, status)
      VALUES (?, ?, ?, 'Introductory Call', ?, 'Onboarding introduction call with account manager', 'scheduled')
    `).run(customer_id, `${customer.first_name} ${customer.last_name}`, introDateStr, customer.facility_name);
    steps.push(`Introductory call scheduled for ${introDate.toLocaleDateString()}`);

    // Step 3: Send welcome email (simulated)
    const notificationMsg = `Welcome to StarLab! Your account at ${customer.facility_name} has been created. Portal access: Token ${token.substring(0, 8)}...`;
    db.prepare(`
      INSERT INTO notifications (user_id, title, message, type, created_at)
      VALUES (?, ?, ?, 'success', ?)
    `).run(1, `New Customer Onboarded: ${customer.facility_name}`, notificationMsg, now);
    steps.push(`Welcome email sent to ${customer.email || 'no email on file'}`);

    db.prepare(`
      INSERT INTO agent_logs (agent_name, action, input_summary, output_summary, status, customer_id, created_at, completed_at)
      VALUES ('onboarding', 'onboard_customer', ?, ?, 'completed', ?, ?, ?)
    `).run(`Onboarding customer #${customer_id}: ${customer.facility_name}`, steps.join('\n'), customer_id, now, now);

    res.json({ message: 'Onboarding complete', customer_id, customer_name: `${customer.first_name} ${customer.last_name}`, steps });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/agents/customer-success', authMiddleware, (req, res) => {
  try {
    const customers = db.prepare('SELECT * FROM customers').all();
    const analyses = [];
    const now = new Date().toISOString();

    for (const c of customers) {
      const orderCount = db.prepare('SELECT COUNT(*) as c FROM lab_orders WHERE customer_id = ?').get(c.id).c;
      const recentOrders = db.prepare("SELECT COUNT(*) as c FROM lab_orders WHERE customer_id = ? AND created_at >= date('now', '-3 months')").get(c.id).c;
      const prevOrders = db.prepare("SELECT COUNT(*) as c FROM lab_orders WHERE customer_id = ? AND created_at >= date('now', '-6 months') AND created_at < date('now', '-3 months')").get(c.id).c;
      const paidInvoices = db.prepare("SELECT COALESCE(SUM(total),0) as t FROM invoices WHERE customer_id = ? AND status = 'paid'").get(c.id).t;
      const totalInvoiced = db.prepare("SELECT COALESCE(SUM(total),0) as t FROM invoices WHERE customer_id = ?").get(c.id).t;
      const overdueAmount = db.prepare("SELECT COALESCE(SUM(total),0) as t FROM invoices WHERE customer_id = ? AND status = 'overdue'").get(c.id).t;

      let riskScore = 0;
      const riskFactors = [];

      if (prevOrders > 0 && recentOrders < prevOrders * 0.7) {
        riskScore += 3;
        riskFactors.push('Order volume declining (>30% decrease QoQ)');
      }
      if (orderCount === 0) {
        riskScore += 2;
        riskFactors.push('No orders placed yet');
      }
      if (overdueAmount > 1000) {
        riskScore += 3;
        riskFactors.push(`Overdue balance of $${overdueAmount.toFixed(2)}`);
      }
      if (totalInvoiced > 0 && paidInvoices / totalInvoiced < 0.5) {
        riskScore += 2;
        riskFactors.push('Payment rate below 50%');
      }

      const recommendations = [];
      if (riskScore >= 4) {
        recommendations.push('Schedule immediate account review call');
        recommendations.push('Review payment terms and offer payment plan if needed');
      }
      if (riskFactors.some(f => f.includes('volume declining'))) {
        recommendations.push('Reach out to discuss testing needs and promote new panel options');
      }
      if (orderCount === 0) {
        recommendations.push('Send onboarding reminder and offer portal training');
      }
      if (recommendations.length === 0) {
        recommendations.push('Account is healthy. Schedule regular quarterly review.');
      }

      analyses.push({
        customer_id: c.id,
        customer_name: `${c.first_name} ${c.last_name}`,
        facility: c.facility_name,
        order_count: orderCount,
        recent_orders_3mo: recentOrders,
        prev_orders_3mo: prevOrders,
        total_revenue: paidInvoices,
        overdue: overdueAmount,
        risk_score: riskScore,
        risk_factors: riskFactors,
        recommendations
      });

      if (riskScore >= 4) {
        db.prepare(`
          INSERT INTO notifications (user_id, title, message, type, created_at)
          VALUES (?, ?, ?, 'warning', ?)
        `).run(1, `Risk Alert: ${c.facility_name}`, `Risk score ${riskScore}/10. ${riskFactors.join('. ')}`, now);
      }
    }

    db.prepare(`
      INSERT INTO agent_logs (agent_name, action, input_summary, output_summary, status, completed_at)
      VALUES ('customer-success', 'analyze_health', ?, ?, 'completed', ?)
    `).run(`Analyzed ${analyses.length} customers`, `Generated health scores and recommendations for all accounts`, now);

    res.json({ message: 'Customer health analysis complete', analyzed_count: analyses.length, analyses });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/agents/compliance', authMiddleware, (req, res) => {
  try {
    const now = new Date();
    const threeMonthsFromNow = new Date(now);
    threeMonthsFromNow.setMonth(threeMonthsFromNow.getMonth() + 3);
    const alerts = [];
    const nowStr = now.toISOString();

    const customers = db.prepare('SELECT * FROM customers').all();
    for (const c of customers) {
      const expiryDate = new Date(now);
      expiryDate.setFullYear(expiryDate.getFullYear() + 1);
      if (c.created_at) {
        const created = new Date(c.created_at);
        const certExpiry = new Date(created);
        certExpiry.setFullYear(certExpiry.getFullYear() + 1);
        if (certExpiry <= threeMonthsFromNow) {
          alerts.push({
            customer_id: c.id,
            facility: c.facility_name,
            type: 'CLIA Certificate Renewal',
            expiry: certExpiry.toISOString().slice(0, 10),
            days_until_expiry: Math.ceil((certExpiry - now) / (1000 * 60 * 60 * 24))
          });
        }
      }
    }

    const todayNum = now.getDate();
    if (todayNum <= 7) {
      alerts.push({ type: 'Monthly Compliance Report', detail: 'Generate and submit monthly compliance report for regulatory review.' });
    }

    for (const alert of alerts) {
      const title = `Compliance Alert: ${alert.type}`;
      const msg = alert.facility ? `${alert.facility} - ${alert.type} expires ${alert.expiry} (${alert.days_until_expiry} days)` : alert.detail;
      db.prepare(`
        INSERT INTO notifications (user_id, title, message, type, created_at)
        VALUES (?, ?, ?, 'warning', ?)
      `).run(1, title, msg, nowStr);
    }

    db.prepare(`
      INSERT INTO agent_logs (agent_name, action, input_summary, output_summary, status, completed_at)
      VALUES ('compliance', 'check_deadlines', ?, ?, 'completed', ?)
    `).run('Checked compliance deadlines for all customers', `Generated ${alerts.length} compliance alerts`, nowStr);

    res.json({ message: 'Compliance check complete', alerts_count: alerts.length, alerts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================
// PHYSICIAN PORTAL APIS
// ==============================
app.get('/api/portal/dashboard', authMiddleware, physicianOnly, (req, res) => {
  try {
    const stats = db.prepare(`
      SELECT
        COUNT(*) as total_orders,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
        SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as in_progress,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
        SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) as cancelled
      FROM lab_orders WHERE physician_user_id = ?
    `).get(req.user.id);

    const recentResults = db.prepare(`
      SELECT id, patient_name, tests_requested, result_notes, completed_at
      FROM lab_orders WHERE physician_user_id = ? AND status = 'completed'
      ORDER BY completed_at DESC LIMIT 5
    `).all(req.user.id);

    const upcomingAppts = db.prepare(`
      SELECT a.*, c.first_name || ' ' || c.last_name as customer_name
      FROM appointments a LEFT JOIN customers c ON a.customer_id = c.id
      WHERE a.status = 'scheduled' AND a.appointment_date >= datetime('now')
      ORDER BY a.appointment_date ASC LIMIT 5
    `).all();

    const recentOrders = db.prepare(`
      SELECT id, patient_name, tests_requested, status, urgency, created_at
      FROM lab_orders WHERE physician_user_id = ?
      ORDER BY created_at DESC LIMIT 5
    `).all(req.user.id);

    res.json({ stats, recentResults, upcomingAppointments: upcomingAppts, recentOrders });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/portal/orders', authMiddleware, physicianOnly, (req, res) => {
  try {
    const { status } = req.query;
    let query = 'SELECT * FROM lab_orders WHERE physician_user_id = ?';
    const params = [req.user.id];
    if (status) { query += ' AND status = ?'; params.push(status); }
    query += ' ORDER BY created_at DESC';
    const orders = db.prepare(query).all(...params);
    res.json(orders);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/portal/results', authMiddleware, physicianOnly, (req, res) => {
  try {
    const results = db.prepare(`
      SELECT id, patient_name, patient_dob, patient_gender, tests_requested, result_notes, result_value_json, completed_at
      FROM lab_orders WHERE physician_user_id = ? AND status = 'completed'
      ORDER BY completed_at DESC
    `).all(req.user.id);
    res.json(results);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/portal/orders', authMiddleware, physicianOnly, (req, res) => {
  try {
    const { patient_name, patient_dob, patient_gender, patient_address, patient_phone, patient_ssn, insurance_company, insurance_id, insurance_group, diagnosis_codes, tests_requested, clinical_info, urgency } = req.body;
    if (!patient_name || !tests_requested) return res.status(400).json({ error: 'patient_name and tests_requested required' });
    const physician = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    const customer = db.prepare('SELECT id FROM customers WHERE physician_name = ? OR npi_number = ?').get(`${physician.first_name} ${physician.last_name}`, physician.npi_number);
    const result = db.prepare(`
      INSERT INTO lab_orders (customer_id, physician_user_id, patient_name, patient_dob, patient_gender, patient_address, patient_phone, patient_ssn, insurance_company, insurance_id, insurance_group, ordering_physician, npi_number, facility_name, diagnosis_codes, tests_requested, clinical_info, urgency)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(customer ? customer.id : null, req.user.id, patient_name, patient_dob, patient_gender, patient_address, patient_phone, patient_ssn, insurance_company, insurance_id, insurance_group, `${physician.first_name} ${physician.last_name}`, physician.npi_number, physician.facility_name, diagnosis_codes, tests_requested, clinical_info, urgency || 'routine');
    logAudit(req.user.id, 'create', 'lab_order', result.lastInsertRowid, { patient_name, source: 'portal' });
    res.json({ id: result.lastInsertRowid, message: 'Order placed successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================
// ANALYTICS API
// ==============================
app.get('/api/analytics/volumes', authMiddleware, (req, res) => {
  try {
    const { period } = req.query;
    let groupBy, dateFormat;
    if (period === 'day') { groupBy = "strftime('%Y-%m-%d', created_at)"; dateFormat = 'daily'; }
    else if (period === 'week') { groupBy = "strftime('%Y-W%W', created_at)"; dateFormat = 'weekly'; }
    else { groupBy = "strftime('%Y-%m', created_at)"; dateFormat = 'monthly'; }

    const volumes = db.prepare(`
      SELECT ${groupBy} as period, COUNT(*) as order_count, COUNT(DISTINCT customer_id) as unique_customers
      FROM lab_orders GROUP BY period ORDER BY period DESC LIMIT 12
    `).all();

    const byStatus = db.prepare("SELECT status, COUNT(*) as count FROM lab_orders GROUP BY status").all();
    const byUrgency = db.prepare("SELECT urgency, COUNT(*) as count FROM lab_orders GROUP BY urgency").all();

    res.json({ period: dateFormat, volumes, breakdown: { byStatus, byUrgency } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/analytics/tests', authMiddleware, (req, res) => {
  try {
    const orders = db.prepare("SELECT tests_requested FROM lab_orders WHERE tests_requested IS NOT NULL").all();
    const testCounts = {};
    for (const o of orders) {
      const tests = o.tests_requested.split(',').map(t => t.trim());
      for (const t of tests) {
        testCounts[t] = (testCounts[t] || 0) + 1;
      }
    }
    const sorted = Object.entries(testCounts).map(([test, count]) => ({ test, count })).sort((a, b) => b.count - a.count);
    res.json({ most_ordered: sorted.slice(0, 15), total_unique_tests: sorted.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/analytics/customers', authMiddleware, (req, res) => {
  try {
    const rankings = db.prepare(`
      SELECT c.id, c.first_name, c.last_name, c.facility_name, c.county,
        COUNT(lo.id) as order_count,
        COUNT(DISTINCT lo.patient_name) as unique_patients,
        COALESCE(SUM(inv.total), 0) as total_revenue,
        COUNT(DISTINCT i.id) as interaction_count
      FROM customers c
      LEFT JOIN lab_orders lo ON c.id = lo.customer_id
      LEFT JOIN invoices inv ON c.id = inv.customer_id AND inv.status = 'paid'
      LEFT JOIN interactions i ON c.id = i.customer_id
      GROUP BY c.id ORDER BY order_count DESC
    `).all();
    res.json(rankings);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/analytics/revenue', authMiddleware, (req, res) => {
  try {
    const monthly = db.prepare(`
      SELECT strftime('%Y-%m', created_at) as month,
        SUM(CASE WHEN status = 'paid' THEN total ELSE 0 END) as collected,
        SUM(CASE WHEN status = 'pending' THEN total ELSE 0 END) as pending,
        SUM(CASE WHEN status = 'overdue' THEN total ELSE 0 END) as overdue
      FROM invoices GROUP BY month ORDER BY month DESC LIMIT 12
    `).all();

    const byCustomer = db.prepare(`
      SELECT c.facility_name, SUM(inv.total) as total, inv.status
      FROM invoices inv JOIN customers c ON inv.customer_id = c.id
      GROUP BY c.facility_name, inv.status ORDER BY total DESC
    `).all();

    const totals = db.prepare(`
      SELECT status, COUNT(*) as count, SUM(total) as total
      FROM invoices GROUP BY status
    `).all();

    res.json({ monthly, byCustomer, totals });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/analytics/predictive', authMiddleware, async (req, res) => {
  try {
    const monthlyVolumes = db.prepare(`
      SELECT strftime('%Y-%m', created_at) as month, COUNT(*) as orders
      FROM lab_orders GROUP BY month ORDER BY month ASC LIMIT 6
    `).all();
    const revenueTrend = db.prepare(`
      SELECT strftime('%Y-%m', created_at) as month, SUM(total) as revenue
      FROM invoices WHERE status = 'paid' GROUP BY month ORDER BY month ASC LIMIT 6
    `).all();

    const prompt = `Analyze these lab order trends: Monthly orders: ${JSON.stringify(monthlyVolumes)}. Revenue trend: ${JSON.stringify(revenueTrend)}. Provide predictions for next quarter. Return JSON with keys: predicted_monthly_orders (array of {month, predicted}), predicted_revenue (array of {month, predicted}), growth_rate (string), concerns (array of strings), recommendations (array of strings).`;
    const response = await callOllama(prompt, 'You are a healthcare analytics AI. Analyze trends and make predictions. Return ONLY valid JSON.');
    let parsed;
    try {
      parsed = JSON.parse(response);
    } catch (e) {
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0]);
      } else {
        parsed = { predicted_monthly_orders: [], predicted_revenue: [], growth_rate: 'N/A', concerns: ['Unable to generate AI predictions'], recommendations: ['Check Ollama service'] };
      }
    }
    res.json({ trends: { monthlyVolumes, revenueTrend }, predictions: parsed });
  } catch (err) {
    res.status(500).json({ error: err.message, fallback: { trends: { monthlyVolumes: [], revenueTrend: [] }, predictions: null } });
  }
});

// ==============================
// Users API (admin only)
// ==============================
app.get('/api/users', authMiddleware, adminOnly, (req, res) => {
  try {
    const users = db.prepare('SELECT id, username, role, first_name, last_name, email, phone, facility_name, npi_number, created_at FROM users').all();
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================
// SPA FALLBACK
// ==============================
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ==============================
// START SERVER
// ==============================
app.listen(PORT, () => {
  console.log(`\n  StarLab Modern Server`);
  console.log(`  ${'='.repeat(30)}`);
  console.log(`  Port:        ${PORT}`);
  console.log(`  Database:    ${path.join(__dirname, 'data', 'crm.db')}`);
  console.log(`  Auth:        Bearer token (in-memory)`);
  console.log(`  Demo users:  admin/admin123, jsmith/demo123, staff1/demo123, etc.`);
  console.log(`  AI endpoint: http://localhost:11434 (Ollama)`);
  console.log(`  ${'='.repeat(30)}\n`);
});
