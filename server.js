const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3007;

// Middleware
app.use((req, res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
    next();
});
app.use(cors());
app.use(express.json());
// Serve static frontend files from current directory
app.use(express.static(path.join(__dirname), {
    setHeaders: (res, path) => {
        if (path.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
        }
    }
}));

// Fallback route to serve index.html for frontend routing
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});
// Load .env file if exists
const fs = require('fs');
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
    try {
        const envContent = fs.readFileSync(envPath, 'utf8');
        envContent.split(/\r?\n/).forEach(line => {
            const trimmed = line.trim();
            if (trimmed && !trimmed.startsWith('#')) {
                const eqIdx = trimmed.indexOf('=');
                if (eqIdx > 0) {
                    const key = trimmed.substring(0, eqIdx).trim();
                    const val = trimmed.substring(eqIdx + 1).trim();
                    process.env[key] = val;
                }
            }
        });
        console.log("Loaded environment variables from .env file");
    } catch (e) {
        console.error("Error loading .env file:", e.message);
    }
}

// Database Setup
let pool;

if (process.env.DATABASE_URL) {
    console.log("Using PostgreSQL Database (Production)");
    const { Pool } = require('pg');
    pool = new Pool({
        connectionString: process.env.DATABASE_URL,
        ssl: { rejectUnauthorized: false }
    });
} else {
    console.log("Using SQLite Database (Local Development)");
    const sqlite3 = require('sqlite3').verbose();
    const db = new sqlite3.Database(path.join(__dirname, 'database.sqlite'));
    
    pool = {
        query: (sql, params) => {
            return new Promise((resolve, reject) => {
                const isInsert = sql.trim().toUpperCase().startsWith('INSERT');
                const hasReturning = /RETURNING\s+/i.test(sql);
                
                // Convert PostgreSQL $1, $2 to SQLite ? and SERIAL to INTEGER PRIMARY KEY AUTOINCREMENT
                let sqliteSql = sql
                    .replace(/\$\d+/g, '?')
                    .replace(/SERIAL\s+PRIMARY\s+KEY/gi, 'INTEGER PRIMARY KEY AUTOINCREMENT')
                    .replace(/BOOLEAN\s+DEFAULT\s+TRUE/gi, 'INTEGER DEFAULT 1')
                    .replace(/BOOLEAN\s+DEFAULT\s+FALSE/gi, 'INTEGER DEFAULT 0');
                
                if (isInsert || sql.trim().toUpperCase().startsWith('UPDATE') || sql.trim().toUpperCase().startsWith('DELETE') || sql.trim().toUpperCase().startsWith('CREATE') || sql.trim().toUpperCase().startsWith('ALTER')) {
                    if (hasReturning) {
                        sqliteSql = sqliteSql.replace(/\s*RETURNING\s+[\s\S]*$/i, '').trim();
                    }
                    db.run(sqliteSql, params || [], function(err) {
                        if (err) return reject(err);
                        if (hasReturning) {
                            resolve({ rows: [{ id: this.lastID }] });
                        } else {
                            resolve({ rows: [] });
                        }
                    });
                } else {
                    db.all(sqliteSql, params || [], (err, rows) => {
                        if (err) return reject(err);
                        resolve({ rows: rows || [] });
                    });
                }
            });
        },
        connect: async (cb) => {
            const client = {
                query: (text, params) => pool.query(text, params),
                release: () => {}
            };
            if (typeof cb === 'function') {
                cb(null, client, () => {});
            }
            return client;
        }
    };
}

// Initialize Tables & Seed Data
async function initDB() {
    try {
        await pool.query(`CREATE TABLE IF NOT EXISTS users (
            id SERIAL PRIMARY KEY,
            username TEXT UNIQUE,
            password TEXT,
            role TEXT,
            estate TEXT
        )`);

        await pool.query(`CREATE TABLE IF NOT EXISTS vehicles (
            id SERIAL PRIMARY KEY,
            plate TEXT, driver TEXT, ritase INTEGER, block TEXT,
            janjang INTEGER, timeDepart TEXT, timeArrive TEXT, date TEXT, estate TEXT
        )`);
        try { await pool.query("ALTER TABLE vehicles ADD COLUMN date TEXT"); } catch(e) {}
        try { await pool.query("ALTER TABLE vehicles ADD COLUMN estate TEXT"); } catch(e) {}
        try { await pool.query("ALTER TABLE vehicles ADD COLUMN divisi TEXT"); } catch(e) {}
        try { await pool.query("ALTER TABLE users ADD COLUMN estate TEXT"); } catch(e) {}
        
        await pool.query(`CREATE TABLE IF NOT EXISTS upkeep (
            id SERIAL PRIMARY KEY,
            block TEXT, type TEXT, target REAL, realized REAL, worker TEXT
        )`);
        try { await pool.query("ALTER TABLE upkeep ADD COLUMN status TEXT DEFAULT 'Aktif'"); } catch(e) {}
        try { await pool.query("ALTER TABLE upkeep ADD COLUMN targetWorkers INTEGER DEFAULT 0"); } catch(e) {}
        try { await pool.query("ALTER TABLE upkeep ADD COLUMN realizedWorkers INTEGER DEFAULT 0"); } catch(e) {}
        try { await pool.query("ALTER TABLE upkeep ADD COLUMN startDate TEXT"); } catch(e) {}
        try { await pool.query("ALTER TABLE upkeep ADD COLUMN estate TEXT DEFAULT 'Bunga Tanjung Estate'"); } catch(e) {}

        await pool.query(`CREATE TABLE IF NOT EXISTS upkeep_history (
            id SERIAL PRIMARY KEY,
            upkeep_id INTEGER, dateAdded TEXT, addedHa REAL, worker TEXT
        )`);
        try { await pool.query("ALTER TABLE upkeep_history ADD COLUMN workers INTEGER DEFAULT 0"); } catch(e) {}

        await pool.query(`CREATE TABLE IF NOT EXISTS pemupukan (
            id SERIAL PRIMARY KEY,
            startDate TEXT,
            block TEXT, plan TEXT, targetKg REAL, realizedKg REAL, status TEXT DEFAULT 'Aktif',
            estate TEXT DEFAULT 'Bunga Tanjung Estate',
            targetHa REAL DEFAULT 0,
            targetWorkers INTEGER DEFAULT 0,
            realizedHa REAL DEFAULT 0,
            realizedWorkers INTEGER DEFAULT 0
        )`);
        try { await pool.query("ALTER TABLE pemupukan ADD COLUMN estate TEXT DEFAULT 'Bunga Tanjung Estate'"); } catch(e) {}
        try { await pool.query("ALTER TABLE pemupukan ADD COLUMN targetHa REAL DEFAULT 0"); } catch(e) {}
        try { await pool.query("ALTER TABLE pemupukan ADD COLUMN targetWorkers INTEGER DEFAULT 0"); } catch(e) {}
        try { await pool.query("ALTER TABLE pemupukan ADD COLUMN realizedHa REAL DEFAULT 0"); } catch(e) {}
        try { await pool.query("ALTER TABLE pemupukan ADD COLUMN realizedWorkers INTEGER DEFAULT 0"); } catch(e) {}

        await pool.query(`CREATE TABLE IF NOT EXISTS pemupukan_history (
            id SERIAL PRIMARY KEY,
            pemupukan_id INTEGER, dateAdded TEXT, addedKg REAL, manpower INTEGER DEFAULT 0
        )`);

        await pool.query(`CREATE TABLE IF NOT EXISTS harvesting_monthly (
            id SERIAL PRIMARY KEY,
            estate TEXT, divisi TEXT, month TEXT, target_kg REAL
        )`);

        await pool.query(`CREATE TABLE IF NOT EXISTS harvesting_daily (
            id SERIAL PRIMARY KEY,
            date TEXT, estate TEXT, divisi TEXT, block TEXT, 
            akp REAL, est_janjang REAL, est_kg REAL, plan_pemanen INTEGER, mandor TEXT, pusingan TEXT,
            realized_janjang REAL DEFAULT 0, realized_pemanen INTEGER DEFAULT 0, realized_kg REAL DEFAULT 0, status TEXT DEFAULT 'Draft'
        )`);
        
        const ensureCol = async (tbl, col, typeDef) => {
            try {
                await pool.query(`ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS ${col} ${typeDef}`);
            } catch(e) {
                try {
                    await pool.query(`ALTER TABLE ${tbl} ADD COLUMN ${col} ${typeDef}`);
                } catch(e2) {}
            }
        };

        await ensureCol('harvesting_daily', 'pusingan', 'TEXT');
        await ensureCol('harvesting_daily', 'realized_ha', 'REAL DEFAULT 0');
        await ensureCol('harvesting_daily', 'allocated_trucks', "TEXT DEFAULT '[]'");
        await ensureCol('harvesting_daily', 'ritase_list', "TEXT DEFAULT '[]'");
        try { await pool.query("ALTER TABLE harvesting_daily ALTER COLUMN akp TYPE TEXT USING akp::TEXT"); } catch(e) {}

        // Fix null IDs for SQLite compatibility
        try {
            await pool.query("UPDATE harvesting_daily SET id = rowid WHERE id IS NULL");
            await pool.query("UPDATE harvesting_monthly SET id = rowid WHERE id IS NULL");
            await pool.query("UPDATE vehicles SET id = rowid WHERE id IS NULL");
            await pool.query("UPDATE upkeep SET id = rowid WHERE id IS NULL");
            await pool.query("UPDATE pemupukan SET id = rowid WHERE id IS NULL");
        } catch(e) {}


        await pool.query(`CREATE TABLE IF NOT EXISTS master_divisi (id SERIAL PRIMARY KEY, estate TEXT, name TEXT)`);
        // Added divisi column because it's used in bulk insert checking
        await pool.query(`CREATE TABLE IF NOT EXISTS master_blok (id SERIAL PRIMARY KEY, estate TEXT, name TEXT, bjr REAL DEFAULT 0, divisi TEXT, gross_area REAL DEFAULT 0, sph REAL DEFAULT 0, total_stand REAL DEFAULT 0)`);
        try { await pool.query("ALTER TABLE master_blok ADD COLUMN gross_area REAL DEFAULT 0"); } catch(e) {}
        try { await pool.query("ALTER TABLE master_blok ADD COLUMN sph REAL DEFAULT 0"); } catch(e) {}
        try { await pool.query("ALTER TABLE master_blok ADD COLUMN total_stand REAL DEFAULT 0"); } catch(e) {}
        await pool.query(`CREATE TABLE IF NOT EXISTS master_truk (id SERIAL PRIMARY KEY, estate TEXT, plate_number TEXT, supir TEXT)`);
        await pool.query(`CREATE TABLE IF NOT EXISTS master_pupuk (id SERIAL PRIMARY KEY, estate TEXT, name TEXT)`);
        await pool.query(`CREATE TABLE IF NOT EXISTS master_supir (id SERIAL PRIMARY KEY, estate TEXT, name TEXT)`);
        await pool.query(`CREATE TABLE IF NOT EXISTS master_supply_chain (id SERIAL PRIMARY KEY, mill TEXT, estate TEXT, is_ffb BOOLEAN DEFAULT TRUE, is_efb BOOLEAN DEFAULT TRUE)`);
        try { await pool.query("ALTER TABLE master_supply_chain ADD COLUMN is_ffb BOOLEAN DEFAULT TRUE"); } catch(e) {}
        try { await pool.query("ALTER TABLE master_supply_chain ADD COLUMN is_efb BOOLEAN DEFAULT TRUE"); } catch(e) {}
        
        await pool.query(`CREATE TABLE IF NOT EXISTS master_supply_chain_list (id SERIAL PRIMARY KEY, name TEXT UNIQUE, abbr TEXT)`);
        const scListCount = await pool.query('SELECT count(*) AS count FROM master_supply_chain_list');
        if (parseInt(scListCount.rows[0].count) === 0) {
            const seedData = [
                ['Bunga Tanjung Estate', 'BTEE'],
                ['Sungai Teramang Estate', 'STGE'],
                ['Air Bikuk Estate', 'ABKE'],
                ['Batu Kuda Estate', 'BKDE'],
                ['Air Buluh Estate', 'ABEE'],
                ['Malin Deman Estate', 'MDEE'],
                ['Tanah Rekah Estate', 'TREE'],
                ['Muko Muko Estate', 'MMEE'],
                ['Sei Jerinjing Estate', 'SJEE'],
                ['Talang Petai Estate', 'TPEE'],
                ['Sungai Kiang Estate', 'SKGE'],
                ['Air Majunto Estate', 'AMJE'],
                ['Small Holder', '3rd Prty'],
                ['PIHAK KE-3 MILL BUNGA TANJUNG', '3rd Prty'],
                ['KMD', 'KMD'],
                ['KHJLT', 'KHJLT'],
                ['PLAB', 'PLAB'],
                ['PLAM', 'PLAM']
            ];
            for (const item of seedData) {
                await pool.query('INSERT INTO master_supply_chain_list (name, abbr) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING', [item[0], item[1]]);
            }
        }
        await pool.query(`CREATE TABLE IF NOT EXISTS tonase_hourly (
            id SERIAL PRIMARY KEY,
            date TEXT,
            mill TEXT,
            estate TEXT,
            time_hour TEXT,
            target_kg REAL DEFAULT 0,
            realized_kg REAL DEFAULT 0
        )`);
        try { await pool.query("ALTER TABLE tonase_hourly ADD COLUMN realized_trip INTEGER DEFAULT 0"); } catch(e) {}

        await pool.query(`CREATE TABLE IF NOT EXISTS lf_received_daily (
            id SERIAL PRIMARY KEY,
            date TEXT,
            mill TEXT,
            estate TEXT,
            actual_lf_tonase REAL DEFAULT 0,
            actual_ffb_tonase REAL DEFAULT 0
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS efb_transport_daily (
            id SERIAL PRIMARY KEY,
            date TEXT,
            mill TEXT,
            estate TEXT,
            tonase REAL DEFAULT 0,
            trip INTEGER DEFAULT 0,
            target REAL DEFAULT 0
        )`);
        try { await pool.query("ALTER TABLE efb_transport_daily ADD COLUMN target REAL DEFAULT 0"); } catch(e) {}
        await pool.query(`CREATE TABLE IF NOT EXISTS despatch_daily (
            id SERIAL PRIMARY KEY,
            date TEXT,
            mill TEXT,
            product TEXT,
            trip INTEGER DEFAULT 0,
            tonase REAL DEFAULT 0
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS mill_daily_config (
            id SERIAL PRIMARY KEY,
            date TEXT,
            mill TEXT,
            is_processing INTEGER DEFAULT 0,
            efb_ratio REAL DEFAULT 0,
            sisa_kemarin_jjk REAL DEFAULT 0,
            is_locked INTEGER DEFAULT 0
        )`);


        await pool.query(`CREATE TABLE IF NOT EXISTS processing_liquid (
            id SERIAL PRIMARY KEY,
            date TEXT, mill TEXT, time_hour TEXT,
            cot_oil REAL, cot_water REAL, cot_temp REAL, cot_sludge REAL, cot_solid REAL,
            cst1_oil REAL, cst1_water REAL, cst1_temp REAL, cst1_sludge REAL, cst1_solid REAL, cst1_level_minyak REAL,
            sludge_tank_oil REAL, sludge_tank_water REAL, sludge_tank_temp REAL, sludge_tank_sludge REAL, sludge_tank_solid REAL
        )`);

        await pool.query(`CREATE TABLE IF NOT EXISTS processing_ffa (
            id SERIAL PRIMARY KEY,
            date TEXT, mill TEXT, time_hour TEXT,
            ffa REAL, moist REAL
        )`);
        
        // Alter table for new ffa parameters (Before & After Washing Plant)
        const alterCols = [
            'ffa_b REAL', 'moist_b REAL', 'dirt_b REAL',
            'ffa_a REAL', 'moist_a REAL', 'dirt_a REAL'
        ];
        for (let col of alterCols) {
            try {
                await pool.query(`ALTER TABLE processing_ffa ADD COLUMN ${col}`);
            } catch (e) {
                // Ignore if column already exists (SQLite duplicate column error)
            }
        }

        await pool.query(`CREATE TABLE IF NOT EXISTS processing_smoke_density (
            id SERIAL PRIMARY KEY,
            date TEXT,
            mill TEXT,
            boiler_no INTEGER,
            time_slot TEXT,
            opacity REAL
        )`);

        await pool.query(`CREATE TABLE IF NOT EXISTS water_analysis (
            id SERIAL PRIMARY KEY,
            date TEXT, mill TEXT,
            raw_ph REAL, raw_tds REAL, raw_thardness REAL, raw_silica REAL, raw_turbidity REAL, raw_cloride REAL,
            wtp_ph REAL, wtp_tds REAL, wtp_turbidity REAL, wtp_cloride REAL,
            sand_ph REAL, sand_tds REAL, sand_turbidity REAL, sand_cloride REAL,
            cation_ph REAL, cation_tds REAL, cation_thardness REAL,
            anion_ph REAL, anion_tds REAL, anion_silica REAL,
            feed_ph REAL, feed_tds REAL, feed_thardness REAL, feed_silica REAL, feed_cloride REAL,
            boiler2j_ph REAL, boiler2j_tds REAL, boiler2j_palkanity REAL, boiler2j_malkanity REAL, boiler2j_oalkanity REAL, boiler2j_thardness REAL, boiler2j_silica REAL, boiler2j_phospate REAL, boiler2j_sulfite REAL, boiler2j_chloride REAL,
            boiler_proses_ph REAL, boiler_proses_tds REAL, boiler_proses_phospate REAL, boiler_proses_sulfite REAL
        )`);

        await pool.query(`CREATE TABLE IF NOT EXISTS water_boiler_hourly (
            id SERIAL PRIMARY KEY,
            date TEXT, mill TEXT, time_hour TEXT,
            ph REAL, tds REAL, palkanity REAL, malkanity REAL, oalkanity REAL,
            thardness REAL, silica REAL, phospate REAL, sulfite REAL, chloride REAL
        )`);

        await pool.query(`CREATE TABLE IF NOT EXISTS ffb_quality (
            id SERIAL PRIMARY KEY,
            date TEXT, mill TEXT, estate TEXT, divisi TEXT, blok TEXT, no_truck TEXT,
            bg_gram REAL,
            bd_gram REAL, bd_percent REAL,
            t_segar_gram REAL, t_segar_percent REAL,
            busuk_gram REAL, busuk_percent REAL,
            sampah_gram REAL, sampah_percent REAL
        )`);

        try {
            await pool.query(`ALTER TABLE ffb_quality ADD COLUMN blok TEXT`);
        } catch (e) {
            // Ignore if column already exists
        }

        await pool.query(`CREATE TABLE IF NOT EXISTS ffb_crop_quality (
            id SERIAL PRIMARY KEY,
            date TEXT, mill TEXT, estate TEXT, time_check TEXT DEFAULT '', sp_no TEXT DEFAULT '', divisi TEXT, blok TEXT, no_truck TEXT, net_ffb_kg REAL DEFAULT 0,
            unripe INTEGER, underripe INTEGER, normal_ripe INTEGER,
            over_ripe INTEGER, empty_bunch INTEGER, long_stalk INTEGER, rat_damage INTEGER DEFAULT 0, total_janjang INTEGER
        )`);

        try {
            await pool.query(`ALTER TABLE ffb_crop_quality ADD COLUMN rat_damage INTEGER DEFAULT 0`);
        } catch (e) {
            // Ignore if column already exists
        }
        try {
            await pool.query(`ALTER TABLE ffb_crop_quality ADD COLUMN time_check TEXT DEFAULT ''`);
        } catch (e) {
            // Ignore if column already exists
        }
        try {
            await pool.query(`ALTER TABLE ffb_crop_quality ADD COLUMN sp_no TEXT DEFAULT ''`);
        } catch (e) {
            // Ignore if column already exists
        }
        try {
            await pool.query(`ALTER TABLE ffb_crop_quality ADD COLUMN net_ffb_kg REAL DEFAULT 0`);
        } catch (e) {
            // Ignore if column already exists
        }

        try {
            await pool.query(`ALTER TABLE master_truk ADD COLUMN supir TEXT`);
        } catch (e) {
            // Ignore if column already exists
        }

        // HACCP TABLES
        await pool.query(`CREATE TABLE IF NOT EXISTS haccp_personal_hygiene (
            id SERIAL PRIMARY KEY,
            mill TEXT,
            date TEXT,
            time_in TEXT,
            name TEXT,
            institution TEXT,
            purpose TEXT,
            target_area TEXT,
            q_demam TEXT,
            q_batuk TEXT,
            q_diare TEXT,
            q_luka TEXT,
            q_tifus TEXT,
            q_obat TEXT,
            q_hepatitis TEXT,
            q_jaundice TEXT,
            q_kontak_hep TEXT,
            is_allowed INTEGER DEFAULT 1,
            notes TEXT,
            officer_name TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`);

        await pool.query(`CREATE TABLE IF NOT EXISTS haccp_cpo_tank (
            id SERIAL PRIMARY KEY,
            mill TEXT,
            date TEXT,
            time_check TEXT,
            vehicle_type TEXT,
            vehicle_no TEXT,
            driver_name TEXT,
            checklist_data TEXT,
            status_kelayakan TEXT,
            inspector_name TEXT,
            acknowledged_by TEXT,
            notes TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )`);

        // BIOGAS PLANT DAILY REPORT TABLE
        await pool.query(`CREATE TABLE IF NOT EXISTS biogas_plant_daily (
            id SERIAL PRIMARY KEY,
            mill TEXT NOT NULL,
            date TEXT NOT NULL,
            shift TEXT DEFAULT '',
            slot_order INTEGER NOT NULL,
            time_slot TEXT NOT NULL,
            ict_flow REAL,
            ict_total_vol REAL,
            ir1_flow REAL,
            ir1_total_vol REAL,
            ir2_flow REAL,
            ir2_total_vol REAL,
            rr1_flow REAL,
            rr1_total_vol REAL,
            rr2_flow REAL,
            rr2_total_vol REAL,
            gas_flow REAL,
            gas_total_vol REAL,
            gas_methane REAL,
            temp_ct_in REAL,
            temp_ct_out REAL,
            temp_pome_in REAL,
            temp_pome_out REAL,
            press_pump_1 REAL,
            press_pump_2 REAL,
            flare_pilot REAL,
            flare_temp REAL,
            flare_stack REAL,
            remarks TEXT DEFAULT '',
            operator_name TEXT DEFAULT '',
            updated_at TEXT DEFAULT '',
            UNIQUE(mill, date, slot_order)
        )`);
        try {
            await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_biogas_plant_mill_date_slot ON biogas_plant_daily (mill, date, slot_order)`);
        } catch (e) {}

        // Seed Users
        const userCount = await pool.query('SELECT COUNT(*) FROM users');
        if (parseInt(userCount.rows[0].count) === 0) {
            const seedUsers = [
                ['admin', 'admin123', 'Admin'],
                ['SFM', 'SFM123', 'Senior Field Manager'],
                ['MGR', 'MGR123', 'Manager'],
                ['ASK', 'ASK123', 'Askep'],
                ['AST', 'AST123', 'Assistant'],
                ['KRND', 'KRND123', 'Krani Divisi'],
                ['SPR', 'SPR123', 'Supir'],
                ['SCR', 'SCR123', 'Security'],
                ['KRNM', 'KRNM123', 'Krani Mill'],
                ['MDR', 'MDR123', 'Mandor']
            ];
            for (let user of seedUsers) {
                await pool.query('INSERT INTO users (username, password, role) VALUES ($1, $2, $3)', user);
            }
        }
        
        // Auto-seed default Biogas Operator user if not present
        try {
            const biogasUserCheck = await pool.query("SELECT id FROM users WHERE LOWER(role) = 'biogas operator' OR LOWER(username) = 'biogas'");
            if (!biogasUserCheck.rows || biogasUserCheck.rows.length === 0) {
                try {
                    await pool.query(
                        "INSERT INTO users (username, password, role, estate, password_hash, name) VALUES ($1, $2, $3, $4, $5, $1)",
                        ['BIOGAS', 'biogas123', 'Biogas Operator', 'Dendy Marker Mill', 'biogas123']
                    );
                } catch (e) {
                    await pool.query(
                        "INSERT INTO users (username, password, role, estate) VALUES ($1, $2, $3, $4)",
                        ['BIOGAS', 'biogas123', 'Biogas Operator', 'Dendy Marker Mill']
                    );
                }
                console.log('Seeded default Biogas Operator user (BIOGAS).');
            }
        } catch (e) {
            console.warn('Could not auto-seed Biogas Operator user:', e.message);
        }

        // Auto-fix null estates for previously seeded users
        await pool.query("UPDATE users SET estate = 'Semua Estate (Khusus Admin)' WHERE role IN ('Senior Field Manager') AND (estate IS NULL OR estate = '')");
        await pool.query("UPDATE users SET estate = 'Bunga Tanjung Estate' WHERE role NOT IN ('Admin', 'Senior Field Manager') AND (estate IS NULL OR estate = '')");
        
        // Auto-fix typo Maling Demang
        const tablesWithEstate = ['users', 'vehicles', 'upkeep', 'pemupukan', 'harvesting_monthly', 'harvesting_daily', 'master_divisi', 'master_blok', 'master_truk', 'master_supir', 'master_supply_chain', 'tonase_hourly'];
        for (let t of tablesWithEstate) {
            try { await pool.query(`UPDATE ${t} SET estate = 'Malin Deman Estate' WHERE estate LIKE '%Maling Demang%' OR estate LIKE '%Malin Demang%'`); } catch(e) {}
        }
        try { await pool.query(`UPDATE users SET estate = REPLACE(estate, 'Maling Demang Estate', 'Malin Deman Estate')`); } catch(e) {}
        try { await pool.query(`UPDATE users SET estate = REPLACE(estate, 'Malin Demang Estate', 'Malin Deman Estate')`); } catch(e) {}
        

        // Seed Default Data
        const vCount = await pool.query('SELECT COUNT(*) FROM vehicles');
        if (parseInt(vCount.rows[0].count) === 0) {
            await pool.query(`INSERT INTO vehicles (plate, driver, ritase, block, janjang, timeDepart, timeArrive) VALUES 
                ('BK 1234 XY', 'Budi', 1, 'A01', 450, '08:00', '08:45'),
                ('BK 5678 ZA', 'Anto', 2, 'B12', 380, '09:15', '')`);
        }

        const uCount = await pool.query('SELECT COUNT(*) FROM upkeep');
        if (parseInt(uCount.rows[0].count) === 0) {
            await pool.query(`INSERT INTO upkeep (block, type, target, realized, worker) VALUES 
                ('A01', 'Pruning', 15, 10, 'Mandor Joko'),
                ('C05', 'Weeding', 20, 20, 'Mandor Supri')`);
        }

        const pCount = await pool.query('SELECT COUNT(*) FROM pemupukan');
        if (parseInt(pCount.rows[0].count) === 0) {
            await pool.query(`INSERT INTO pemupukan (startDate, block, plan, targetKg, realizedKg) VALUES 
                ('2026-05-30', 'B12', 'Urea Tahap 1', 500, 250),
                ('2026-05-30', 'D04', 'MOP Tahap 2', 300, 300)`);
        }

        await pool.query(`CREATE TABLE IF NOT EXISTS harvesting (
            id SERIAL PRIMARY KEY,
            block TEXT,
            targetJanjang REAL,
            realizedJanjang REAL,
            bjr REAL
        )`);
        const hCount = await pool.query('SELECT COUNT(*) FROM harvesting');
        if (parseInt(hCount.rows[0].count) === 0) {
            await pool.query(`INSERT INTO harvesting (block, targetJanjang, realizedJanjang, bjr) VALUES 
                ('A01', 1000, 850, 18.5),
                ('B12', 800, 200, 19.2)`);
        }
        // ROLE PERMISSIONS TABLE
        await pool.query(`CREATE TABLE IF NOT EXISTS role_permissions (
            id SERIAL PRIMARY KEY,
            role TEXT NOT NULL,
            module TEXT NOT NULL,
            can_view INTEGER DEFAULT 0,
            can_input INTEGER DEFAULT 0,
            can_edit INTEGER DEFAULT 0,
            can_delete INTEGER DEFAULT 0,
            UNIQUE(role, module)
        )`);

        try {
            await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_role_permissions_role_module ON role_permissions (role, module)`);
        } catch (e) {}

        await seedRolePermissions(false);
        const permCount = await pool.query('SELECT count(*) AS count FROM role_permissions');
        if (parseInt(permCount.rows[0].count) > 0) {
            try {
                await pool.query("UPDATE role_permissions SET can_delete = 1 WHERE LOWER(role) LIKE '%manager%mill%' AND module IN ('ffb_quality', 'processing', 'water', 'tonase', 'vehicle', 'dashboard', 'mill_dashboard', 'biogas_plant')");
            } catch (e) {
                console.warn("Could not auto-update Manager Mill permissions:", e);
            }
        }

        console.log('Database initialized successfully.');
    } catch (err) {
        console.error('Database initialization error:', err);
    }
}

const defaultModulesList = [
    'dashboard', 'vehicle', 'pemupukan', 'upkeep', 'tonase',
    'harvesting', 'processing', 'water', 'ffb_quality', 'mill_dashboard',
    'haccp', 'biogas_plant', 'master', 'users'
];

const defaultRolePermissionsMap = {
    'Admin': {
        dashboard: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        vehicle: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        pemupukan: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        upkeep: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        tonase: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        harvesting: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        processing: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        water: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        ffb_quality: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        mill_dashboard: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        haccp: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        master: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        users: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 }
    },
    'Director': {
        dashboard: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        mill_dashboard: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Senior Field Manager': {
        dashboard: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Senior Mill Manager': {
        dashboard: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        mill_dashboard: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Office Head Assistant': {
        dashboard: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        master: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Office Assistant (OAA)': {
        dashboard: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        pemupukan: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        upkeep: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        tonase: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        processing: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        master: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Office Assistant Mill': {
        dashboard: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        pemupukan: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        harvesting: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        water: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        ffb_quality: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        mill_dashboard: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        haccp: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        master: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Manager': {
        dashboard: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Manager Mill': {
        dashboard: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        vehicle: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        pemupukan: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        harvesting: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        water: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        ffb_quality: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        mill_dashboard: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        haccp: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Supervisor Mill': {
        dashboard: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        pemupukan: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        harvesting: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        water: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        ffb_quality: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        mill_dashboard: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        haccp: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Askep': {
        dashboard: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        pemupukan: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        upkeep: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        tonase: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        processing: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Assistant': {
        dashboard: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        pemupukan: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        upkeep: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        tonase: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        processing: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Mandor': {
        dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 1, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 1, can_input: 1, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 1, can_input: 1, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 1, can_input: 1, can_edit: 0, can_delete: 0 },
        processing: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Krani Divisi': {
        dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 1, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 1, can_input: 1, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 1, can_input: 1, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 1, can_input: 1, can_edit: 0, can_delete: 0 },
        processing: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Krani Mill': {
        dashboard: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        harvesting: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        water: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        ffb_quality: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Grading': {
        dashboard: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        mill_dashboard: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Analis': {
        dashboard: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        processing_liquid_ffa: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        processing_smoke_density: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        ffb_quality: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        mill_dashboard: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Supir': {
        dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 1, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Security': {
        dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 1, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Security Mill': {
        dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 1, can_input: 1, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        water: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Boiler Operator': {
        dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        processing_liquid_ffa: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        processing_smoke_density: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        water: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        ffb_quality: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    },
    'Document Control': {
        dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        vehicle: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        pemupukan: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        upkeep: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        tonase: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        harvesting: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        processing: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        water: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        ffb_quality: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        haccp: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
        master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
        users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
    }
};

defaultRolePermissionsMap['Biogas Operator'] = {
    dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
    vehicle: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
    pemupukan: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
    upkeep: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
    tonase: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
    harvesting: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
    processing: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
    water: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
    ffb_quality: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
    mill_dashboard: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
    haccp: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
    biogas_plant: { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
    master: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 },
    users: { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 }
};

// Populate default biogas_plant permissions for all roles
const biogasRoleDefaults = {
    'Admin': { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
    'Director': { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
    'Senior Mill Manager': { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
    'Manager Mill': { can_view: 1, can_input: 1, can_edit: 1, can_delete: 1 },
    'Supervisor Mill': { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
    'Office Assistant Mill': { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
    'Krani Mill': { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
    'Analis': { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
    'Grading': { can_view: 1, can_input: 0, can_edit: 0, can_delete: 0 },
    'Document Control': { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 },
    'Biogas Operator': { can_view: 1, can_input: 1, can_edit: 1, can_delete: 0 }
};
for (const [role, mods] of Object.entries(defaultRolePermissionsMap)) {
    if (!mods.biogas_plant) {
        mods.biogas_plant = biogasRoleDefaults[role]
            ? { ...biogasRoleDefaults[role] }
            : { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 };
    }
}

const subSheetParentMap = {
    'vehicle_monitor': 'vehicle',
    'vehicle_analytics': 'vehicle',
    'pemupukan_monitor': 'pemupukan',
    'pemupukan_analytics': 'pemupukan',
    'upkeep_monitor': 'upkeep',
    'upkeep_analytics': 'upkeep',
    'tonase_monitor': 'tonase',
    'tonase_summary': 'tonase',
    'harvesting_monitor': 'harvesting',
    'harvesting_analytics': 'harvesting',
    'processing_liquid_ffa': 'processing',
    'processing_smoke_density': 'processing',
    'water_sebelum': 'water',
    'water_boiler': 'water',
    'ffb_loose': 'ffb_quality',
    'ffb_crop': 'ffb_quality',
    'ffb_detail': 'ffb_quality',
    'ffb_monthly': 'ffb_quality',
    'haccp_hygiene': 'haccp',
    'haccp_cpo_tank': 'haccp'
};

// Populate sub-sheet defaults from parent modules when not explicitly specified
for (const [role, mods] of Object.entries(defaultRolePermissionsMap)) {
    for (const [subId, parentId] of Object.entries(subSheetParentMap)) {
        if (!mods[subId]) {
            const parentPerms = mods[parentId] || { can_view: 0, can_input: 0, can_edit: 0, can_delete: 0 };
            mods[subId] = { ...parentPerms };
        }
    }
}

async function seedRolePermissions(force = false) {
    let client;
    try {
        if (typeof pool.connect === 'function') {
            client = await pool.connect();
        }
        const runner = client || pool;

        await runner.query('BEGIN');

        if (force) {
            await runner.query('DELETE FROM role_permissions');
        }

        const items = [];
        for (const [role, modules] of Object.entries(defaultRolePermissionsMap)) {
            for (const [module, perms] of Object.entries(modules)) {
                items.push({
                    role,
                    module,
                    can_view: perms.can_view || 0,
                    can_input: perms.can_input || 0,
                    can_edit: perms.can_edit || 0,
                    can_delete: perms.can_delete || 0
                });
            }
        }

        const chunkSize = 50;
        for (let i = 0; i < items.length; i += chunkSize) {
            const chunk = items.slice(i, i + chunkSize);
            const valueClauses = [];
            const values = [];
            let paramIdx = 1;

            chunk.forEach(p => {
                valueClauses.push(`($${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++})`);
                values.push(p.role, p.module, p.can_view, p.can_input, p.can_edit, p.can_delete);
            });

            const queryText = `
                INSERT INTO role_permissions (role, module, can_view, can_input, can_edit, can_delete)
                VALUES ${valueClauses.join(', ')}
                ON CONFLICT (role, module) DO NOTHING
            `;
            await runner.query(queryText, values);
        }

        await runner.query('COMMIT');
    } catch (err) {
        if (client) {
            try { await client.query('ROLLBACK'); } catch (e) {}
        }
        console.error("Error seeding role_permissions:", err);
    } finally {
        if (client && typeof client.release === 'function') {
            client.release();
        }
    }
}

// Ensure connection works before init
pool.connect((err, client, release) => {
    if (err) {
        console.error('Error connecting to PostgreSQL:', err.message);
    } else {
        console.log('Connected to PostgreSQL database.');
        release();
        initDB();
    }
});

// --- API ENDPOINTS ---

// LOGIN
app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        const result = await pool.query('SELECT id, username, role, estate, password FROM users WHERE LOWER(username) = LOWER($1)', [username]);
        if (result.rows.length > 0) {
            const u = result.rows[0];
            if (!u.password || u.password === password) {
                return res.json({ success: true, user: { id: u.id, username: u.username, role: u.role, estate: u.estate } });
            }
        }
        res.status(401).json({ success: false, message: 'Username atau Password salah!' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// USERS MANAGEMENT
app.get('/api/users', async (req, res) => {
    try {
        const result = await pool.query('SELECT id, username, role, estate FROM users');
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/users', async (req, res) => {
    try {
        const { username, password, role, estate } = req.body;
        const result = await pool.query('INSERT INTO users (username, password, role, estate, password_hash, name) VALUES ($1,$2,$3,$4,$5,$1) RETURNING id', [username, password, role, estate, password || '']);
        res.json({ id: result.rows[0].id, username, role, estate });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/users/:id', async (req, res) => {
    try {
        const id = req.params.id;
        const { role, estate, password } = req.body;
        
        let sql = 'UPDATE users SET role = $1, estate = $2 WHERE id = $3';
        let params = [role, estate, id];
        
        if (password && password.trim() !== '') {
            sql = 'UPDATE users SET role = $1, estate = $2, password = $3 WHERE id = $4';
            params = [role, estate, password, id];
        }
        
        await pool.query(sql, params);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/change-password', async (req, res) => {
    try {
        const { username, oldPassword, newPassword } = req.body;
        
        const userCheck = await pool.query('SELECT id, password FROM users WHERE LOWER(username) = LOWER($1)', [username]);
        if (userCheck.rows.length === 0) {
            return res.status(404).json({ success: false, message: 'Username tidak ditemukan' });
        }
        
        const u = userCheck.rows[0];
        
        if (u.password && u.password !== oldPassword) {
            return res.status(401).json({ success: false, message: 'Password lama salah!' });
        }
        
        await pool.query('UPDATE users SET password = $1 WHERE id = $2', [newPassword, u.id]);
        res.json({ success: true, message: 'Password berhasil diubah' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/users/:id', async (req, res) => {
    try {
        await pool.query('DELETE FROM users WHERE id = $1', [req.params.id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ROLE PERMISSIONS (RBAC) API
app.get('/api/permissions', async (req, res) => {
    try {
        const rows = await pool.query('SELECT * FROM role_permissions ORDER BY role ASC, id ASC');
        const existingPairs = new Set(rows.rows.map(r => `${r.role}::${r.module}`));
        let missingAny = rows.rows.length === 0;
        const hadSubSheets = rows.rows.some(r => r.module === 'processing_smoke_density');
        if (!missingAny) {
            for (const [role, mods] of Object.entries(defaultRolePermissionsMap)) {
                for (const mod of Object.keys(mods)) {
                    if (!existingPairs.has(`${role}::${mod}`)) {
                        missingAny = true;
                        break;
                    }
                }
                if (missingAny) break;
            }
        }
        if (missingAny) {
            await seedRolePermissions(false);
            if (!hadSubSheets) {
                // First-time migration to sub-sheet permissions: ensure Boiler Operator is scoped solely to Smoke Density
                const boilerMods = defaultRolePermissionsMap['Boiler Operator'] || {};
                for (const [mod, p] of Object.entries(boilerMods)) {
                    await pool.query(
                        `UPDATE role_permissions SET can_view = $1, can_input = $2, can_edit = $3, can_delete = $4 WHERE role = 'Boiler Operator' AND module = $5`,
                        [p.can_view, p.can_input, p.can_edit, p.can_delete, mod]
                    );
                }
            }
            const refetched = await pool.query('SELECT * FROM role_permissions ORDER BY role ASC, id ASC');
            return res.json(refetched.rows);
        }
        res.json(rows.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/permissions', async (req, res) => {
    let client;
    try {
        const { permissions } = req.body;
        if (!Array.isArray(permissions) || permissions.length === 0) {
            return res.status(400).json({ error: 'Data permissions tidak valid' });
        }

        if (typeof pool.connect === 'function') {
            client = await pool.connect();
        }
        const runner = client || pool;

        await runner.query('BEGIN');

        const chunkSize = 50;
        for (let i = 0; i < permissions.length; i += chunkSize) {
            const chunk = permissions.slice(i, i + chunkSize);
            const valueClauses = [];
            const values = [];
            let paramIdx = 1;

            chunk.forEach(p => {
                valueClauses.push(`($${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++}, $${paramIdx++})`);
                values.push(
                    p.role,
                    p.module,
                    p.can_view ? 1 : 0,
                    p.can_input ? 1 : 0,
                    p.can_edit ? 1 : 0,
                    p.can_delete ? 1 : 0
                );
            });

            const queryText = `
                INSERT INTO role_permissions (role, module, can_view, can_input, can_edit, can_delete)
                VALUES ${valueClauses.join(', ')}
                ON CONFLICT (role, module) DO UPDATE SET
                    can_view = EXCLUDED.can_view,
                    can_input = EXCLUDED.can_input,
                    can_edit = EXCLUDED.can_edit,
                    can_delete = EXCLUDED.can_delete
            `;
            await runner.query(queryText, values);
        }

        await runner.query('COMMIT');
        res.json({ success: true, count: permissions.length });
    } catch (err) {
        if (client) {
            try { await client.query('ROLLBACK'); } catch (e) {}
        }
        console.error('Error saving role_permissions:', err);
        res.status(500).json({ error: err.message });
    } finally {
        if (client && typeof client.release === 'function') {
            client.release();
        }
    }
});

app.post('/api/permissions/reset', async (req, res) => {
    try {
        await seedRolePermissions(true);
        const rows = await pool.query('SELECT * FROM role_permissions ORDER BY role ASC, id ASC');
        res.json({ success: true, permissions: rows.rows });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// MASTER DATA
app.get('/api/master/:estate', async (req, res) => {
    try {
        const estate = req.params.estate;
        let divisi, blok, truk, pupuk, supir;
        if (estate === 'Semua Estate (Khusus Admin)') {
            divisi = await pool.query('SELECT * FROM master_divisi');
            blok = await pool.query('SELECT * FROM master_blok');
            truk = await pool.query('SELECT * FROM master_truk');
            pupuk = await pool.query('SELECT * FROM master_pupuk');
            supir = await pool.query('SELECT * FROM master_supir');
        } else {
            divisi = await pool.query('SELECT * FROM master_divisi WHERE estate = $1', [estate]);
            blok = await pool.query('SELECT * FROM master_blok WHERE estate = $1', [estate]);
            truk = await pool.query('SELECT * FROM master_truk WHERE estate = $1', [estate]);
            pupuk = await pool.query('SELECT * FROM master_pupuk WHERE estate = $1', [estate]);
            supir = await pool.query('SELECT * FROM master_supir WHERE estate = $1', [estate]);
        }
        
        let supply_chain = { rows: [] };
        if (estate === 'ALL' || estate === 'Semua Estate (Khusus Admin)') {
            supply_chain = await pool.query('SELECT * FROM master_supply_chain');
        } else if (estate.endsWith('Mill')) {
            supply_chain = await pool.query('SELECT * FROM master_supply_chain WHERE mill = $1', [estate]);
        }
        
        const supply_chain_list = await pool.query('SELECT * FROM master_supply_chain_list ORDER BY id ASC');
        
        res.json({
            divisi: divisi.rows,
            blok: blok.rows,
            truk: truk.rows,
            pupuk: pupuk.rows,
            supir: supir.rows,
            supply_chain: supply_chain.rows,
            supply_chain_list: supply_chain_list.rows
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/master_supply_chain_all', async (req, res) => { try { const sc = await pool.query('SELECT * FROM master_supply_chain'); res.json(sc.rows); } catch (err) { res.status(500).json({ error: err.message }); } });

app.get('/api/master_locations', async (req, res) => {
    try {
        const scList = await pool.query('SELECT * FROM master_supply_chain_list ORDER BY name ASC');
        res.json(scList.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/master/supply_chain_list/:oldName', async (req, res) => {
    try {
        const { oldName } = req.params;
        const { name, abbr } = req.body;
        if (!name || !abbr) return res.status(400).json({ error: 'Name and Abbreviation are required' });
        await pool.query('UPDATE master_supply_chain_list SET name = $1, abbr = $2 WHERE name = $3', [name, abbr, oldName]);
        await pool.query('UPDATE master_supply_chain SET estate = $1 WHERE estate = $2', [name, oldName]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/master/supply_chain_list/:name', async (req, res) => {
    try {
        const { name } = req.params;
        await pool.query('DELETE FROM master_supply_chain_list WHERE name = $1', [name]);
        await pool.query('DELETE FROM master_supply_chain WHERE estate = $1', [name]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/master/supply_chain_list', async (req, res) => {
    try {
        const { name, abbr, region } = req.body;
        if (!name || !abbr) return res.status(400).json({ error: 'Name and Abbreviation are required' });
        await pool.query('INSERT INTO master_supply_chain_list (name, abbr, region) VALUES ($1, $2, $3) ON CONFLICT (name) DO UPDATE SET abbr = $2, region = COALESCE($3, master_supply_chain_list.region)', [name, abbr, region]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/master/:type', async (req, res) => {
    try {
        const type = req.params.type;
        const { estate, name, bjr, plate_number, supir, divisi } = req.body;
        let table = `master_${type}`;
        let val = type === 'truk' ? plate_number : name;
        let col = type === 'truk' ? 'plate_number' : 'name';
        
        let checkSql = `SELECT * FROM ${table} WHERE estate = $1 AND ${col} = $2`;
        let checkParams = [estate, val];
        if(type === 'blok') {
            checkSql += ` AND divisi = $3`;
            checkParams.push(divisi);
        }
        
        const existing = await pool.query(checkSql, checkParams);
        if(existing.rows.length > 0) return res.status(400).json({error: 'Data sudah ada!'});
        
        let sql = '';
        let params = [];
        
        if (type === 'divisi') { sql = 'INSERT INTO master_divisi (estate, name) VALUES ($1,$2) RETURNING id'; params = [estate, name]; }
        else if (type === 'blok') { sql = 'INSERT INTO master_blok (estate, name, bjr, divisi, gross_area, sph, total_stand) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id'; params = [estate, name, bjr || 0, divisi || '', req.body.gross_area || 0, req.body.sph || 0, req.body.total_stand || 0]; }
        else if (type === 'truk') { sql = 'INSERT INTO master_truk (estate, plate_number, supir) VALUES ($1,$2,$3) RETURNING id'; params = [estate, plate_number, supir || '']; }
        else if (type === 'pupuk') { sql = 'INSERT INTO master_pupuk (estate, name) VALUES ($1,$2) RETURNING id'; params = [estate, name]; }
        else if (type === 'supir') { sql = 'INSERT INTO master_supir (estate, name) VALUES ($1,$2) RETURNING id'; params = [estate, name]; }
        else return res.status(400).json({error: 'Invalid type'});

        const result = await pool.query(sql, params);
        res.json({ id: result.rows[0].id, success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/master/blok/bulk', async (req, res) => {
    try {
        const { estate, divisi, bloks } = req.body;
        if (!Array.isArray(bloks)) return res.status(400).json({error: "Invalid payload"});
        
        const existing = await pool.query(`SELECT name FROM master_blok WHERE estate = $1 AND divisi = $2`, [estate, divisi]);
        const existingSet = new Set(existing.rows.map(e => e.name));
        const toInsert = bloks.filter(b => !existingSet.has(b.name));
        
        if (toInsert.length === 0) return res.json({ success: true, inserted: 0 });
        
        let valuesStr = [];
        let params = [];
        let paramIndex = 1;
        
        toInsert.forEach(b => {
            valuesStr.push(`($${paramIndex}, $${paramIndex+1}, $${paramIndex+2}, $${paramIndex+3}, $${paramIndex+4}, $${paramIndex+5}, $${paramIndex+6})`);
            params.push(estate, b.name, b.bjr || 0, divisi, b.gross_area || 0, b.sph || 0, b.total_stand || 0);
            paramIndex += 7;
        });
        
        await pool.query(`INSERT INTO master_blok (estate, name, bjr, divisi, gross_area, sph, total_stand) VALUES ${valuesStr.join(',')}`, params);
        res.json({ success: true, inserted: toInsert.length });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/master/truk/bulk', async (req, res) => {
    try {
        const { estate, items } = req.body;
        if (!Array.isArray(items)) return res.status(400).json({error: "Invalid payload"});
        
        const existing = await pool.query(`SELECT plate_number FROM master_truk WHERE estate = $1`, [estate]);
        const existingSet = new Set(existing.rows.map(e => e.plate_number));
        const toInsert = items.filter(b => b && b.plate_number && b.plate_number.trim() !== '' && !existingSet.has(b.plate_number.trim()));
        
        if (toInsert.length === 0) return res.json({ success: true, inserted: 0 });
        
        let valuesStr = [];
        let params = [];
        let paramIndex = 1;
        
        toInsert.forEach(b => {
            valuesStr.push(`($${paramIndex}, $${paramIndex+1}, $${paramIndex+2})`);
            params.push(estate, b.plate_number.trim(), (b.supir || '').trim());
            paramIndex += 3;
        });
        
        await pool.query(`INSERT INTO master_truk (estate, plate_number, supir) VALUES ${valuesStr.join(',')}`, params);
        res.json({ success: true, inserted: toInsert.length });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/master/supir/bulk', async (req, res) => {
    try {
        const { estate, items } = req.body;
        if (!Array.isArray(items)) return res.status(400).json({error: "Invalid payload"});
        
        const existing = await pool.query(`SELECT name FROM master_supir WHERE estate = $1`, [estate]);
        const existingSet = new Set(existing.rows.map(e => e.name));
        const toInsert = items.filter(b => b.trim() !== '' && !existingSet.has(b.trim()));
        
        if (toInsert.length === 0) return res.json({ success: true, inserted: 0 });
        
        let valuesStr = [];
        let params = [];
        let paramIndex = 1;
        
        toInsert.forEach(b => {
            valuesStr.push(`($${paramIndex}, $${paramIndex+1})`);
            params.push(estate, b.trim());
            paramIndex += 2;
        });
        
        await pool.query(`INSERT INTO master_supir (estate, name) VALUES ${valuesStr.join(',')}`, params);
        res.json({ success: true, inserted: toInsert.length });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/master/pupuk/bulk', async (req, res) => {
    try {
        const { estate, items } = req.body;
        if (!Array.isArray(items)) return res.status(400).json({error: "Invalid payload"});
        
        const existing = await pool.query(`SELECT name FROM master_pupuk WHERE estate = $1`, [estate]);
        const existingSet = new Set(existing.rows.map(e => e.name));
        const toInsert = items.filter(b => b.trim() !== '' && !existingSet.has(b.trim()));
        
        if (toInsert.length === 0) return res.json({ success: true, inserted: 0 });
        
        let valuesStr = [];
        let params = [];
        let paramIndex = 1;
        
        toInsert.forEach(b => {
            valuesStr.push(`($${paramIndex}, $${paramIndex+1})`);
            params.push(estate, b.trim());
            paramIndex += 2;
        });
        
        await pool.query(`INSERT INTO master_pupuk (estate, name) VALUES ${valuesStr.join(',')}`, params);
        res.json({ success: true, inserted: toInsert.length });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/master/:type/:id', async (req, res) => {
    try {
        const type = req.params.type;
        const id = req.params.id;
        let table = `master_${type}`;
        await pool.query(`DELETE FROM ${table} WHERE id = $1`, [id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/master/:type/:id', async (req, res) => {
    try {
        const type = req.params.type;
        const id = req.params.id;
        const { name, plate_number, supir, bjr } = req.body;
        let table = `master_${type}`;
        
        let sql, params;
        if (type === 'blok') {
            const { name, bjr, gross_area, sph, total_stand } = req.body;
            sql = 'UPDATE master_blok SET name = $1, bjr = $2, gross_area = $3, sph = $4, total_stand = $5 WHERE id = $6';
            params = [name, bjr || 0, gross_area || 0, sph || 0, total_stand || 0, id];
        } else if (type === 'truk') {
            sql = `UPDATE master_truk SET plate_number = $1, supir = $2 WHERE id = $3`;
            params = [plate_number, supir, id];
        } else {
            sql = `UPDATE ${table} SET name = $1 WHERE id = $2`;
            params = [name, id];
        }
        
        await pool.query(sql, params);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/master/supply_chain/save', async (req, res) => {
    const client = await pool.connect();
    try {
        const { mill, estates } = req.body;
        await client.query('BEGIN');
        await client.query('DELETE FROM master_supply_chain WHERE mill = $1', [mill]);
        for (const est of estates) {
            let estName = typeof est === 'string' ? est : est.estate;
            let is_ffb = typeof est === 'string' ? true : (est.is_ffb !== undefined ? est.is_ffb : true);
            let is_efb = typeof est === 'string' ? true : (est.is_efb !== undefined ? est.is_efb : true);
            await client.query('INSERT INTO master_supply_chain (mill, estate, is_ffb, is_efb) VALUES ($1, $2, $3, $4)', [mill, estName, is_ffb, is_efb]);
        }
        await client.query('COMMIT');
        res.json({ success: true });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

// ALL DATA
app.get('/api/data', async (req, res) => {
    try {
        const vehicles = await pool.query('SELECT * FROM vehicles');
        const upkeep = await pool.query('SELECT * FROM upkeep');
        const pemupukan = await pool.query('SELECT * FROM pemupukan');
        const harvesting_monthly = await pool.query('SELECT * FROM harvesting_monthly');
        const harvesting_daily = await pool.query('SELECT * FROM harvesting_daily');
        
        res.json({
            vehicles: vehicles.rows,
            upkeep: upkeep.rows,
            pemupukan: pemupukan.rows,
            harvesting_monthly: harvesting_monthly.rows,
            harvesting_daily: harvesting_daily.rows
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// VEHICLES
app.post('/api/vehicles', async (req, res) => {
    try {
        const { plate, driver, ritase, block, janjang, timeDepart, timeArrive, date, estate, divisi } = req.body;
        const result = await pool.query(
            'INSERT INTO vehicles (plate, driver, ritase, block, janjang, timeDepart, timeArrive, date, estate, divisi) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id',
            [plate, driver, ritase, block, janjang, timeDepart, timeArrive, date, estate, divisi]
        );
        res.json({ id: result.rows[0].id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/vehicles/:id', async (req, res) => {
    try {
        const { timeArrive } = req.body;
        await pool.query('UPDATE vehicles SET timeArrive = $1 WHERE id = $2', [timeArrive, req.params.id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// UPKEEP
app.post('/api/upkeep', async (req, res) => {
    try {
        const { block, type, target, worker, targetWorkers, startDate, estate } = req.body;
        const result = await pool.query(
            'INSERT INTO upkeep (block, type, target, realized, worker, status, targetWorkers, startDate, estate) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
            [block, type, target, 0, worker, 'Aktif', targetWorkers || 0, startDate || '', estate || 'Bunga Tanjung Estate']
        );
        res.json({ id: result.rows[0].id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/upkeep/:id/add', async (req, res) => {
    try {
        const { additionalHa, dateAdded, worker, workers } = req.body;
        const targetId = parseInt(req.params.id) || req.params.id;
        const addHa = parseFloat(additionalHa) || 0;
        const addWorkers = parseInt(workers) || 0;
        await pool.query('UPDATE upkeep SET realized = COALESCE(realized, 0) + $1, realizedWorkers = COALESCE(realizedWorkers, 0) + $3 WHERE id = $2', [addHa, targetId, addWorkers]);
        try {
            await pool.query(
                'INSERT INTO upkeep_history (upkeep_id, dateAdded, addedHa, worker, workers) VALUES ($1,$2,$3,$4,$5)',
                [targetId, dateAdded, addHa, worker || '', addWorkers]
            );
        } catch(eHistory) {
            console.warn('upkeep_history insert ignored:', eHistory.message);
        }
        res.json({ success: true });
    } catch (err) {
        console.error('Upkeep update error:', err);
        res.status(500).json({ error: err.message });
    }
});


app.get('/api/upkeep/monthly', async (req, res) => {
    try {
        const { estate, month } = req.query; // month like '2026-06'
        if(!month) return res.status(400).json({ error: 'Month parameter required' });
        
        let queryStr = 'SELECT * FROM upkeep WHERE startDate LIKE $1';
        let params = [`${month}%`];
        
        if (estate && estate !== 'ALL') {
            queryStr += ' AND estate = $2';
            params.push(estate);
        }
        
        const upkeepRes = await pool.query(queryStr, params);
        
        // Fetch history for these upkeeps
        const historyRes = await pool.query('SELECT h.* FROM upkeep_history h JOIN upkeep u ON h.upkeep_id = u.id WHERE h.dateAdded LIKE $1', [`${month}%`]);
        
        res.json({
            plan: upkeepRes.rows,
            actual: historyRes.rows
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/upkeep/:id/history', async (req, res) => {
    try {
        const targetId = parseInt(req.params.id) || req.params.id;
        const result = await pool.query('SELECT * FROM upkeep_history WHERE upkeep_id = $1 ORDER BY dateAdded DESC', [targetId]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/upkeep/:id/close', async (req, res) => {
    try {
        const targetId = parseInt(req.params.id) || req.params.id;
        await pool.query('UPDATE upkeep SET status = $1 WHERE id = $2', ['Selesai', targetId]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// PEMUPUKAN
app.post('/api/pemupukan', async (req, res) => {
    try {
        const { startDate, block, plan, targetKg, estate, targetHa, targetWorkers } = req.body;
        const result = await pool.query(
            'INSERT INTO pemupukan (startDate, block, plan, targetKg, realizedKg, status, estate, targetHa, targetWorkers, realizedHa, realizedWorkers) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id',
            [startDate, block, plan, targetKg, 0, 'Aktif', estate || 'Bunga Tanjung Estate', targetHa || 0, targetWorkers || 0, 0, 0]
        );
        res.json({ id: result.rows[0].id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/pemupukan/:id/add', async (req, res) => {
    try {
        const { realizedKg, realizedHa, realizedWorkers } = req.body;
        const targetId = parseInt(req.params.id) || req.params.id;
        const rKg = parseFloat(realizedKg) || 0;
        const rHa = parseFloat(realizedHa) || 0;
        const rWorkers = parseInt(realizedWorkers) || 0;
        await pool.query('UPDATE pemupukan SET realizedKg = $1, realizedHa = $2, realizedWorkers = $3, status = $4 WHERE id = $5', [rKg, rHa, rWorkers, 'Selesai', targetId]);
        res.json({ success: true });
    } catch (err) {
        console.error('Pemupukan update error:', err);
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/pemupukan/:id/history', async (req, res) => {
    try {
        const targetId = parseInt(req.params.id) || req.params.id;
        const result = await pool.query('SELECT * FROM pemupukan_history WHERE pemupukan_id = $1 ORDER BY dateAdded DESC', [targetId]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/pemupukan/:id/close', async (req, res) => {
    try {
        const targetId = parseInt(req.params.id) || req.params.id;
        await pool.query('UPDATE pemupukan SET status = $1 WHERE id = $2', ['Selesai', targetId]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/pemupukan/:id', async (req, res) => {
    try {
        const targetId = parseInt(req.params.id) || req.params.id;
        try { await pool.query('DELETE FROM pemupukan_history WHERE pemupukan_id = $1', [targetId]); } catch(e){}
        await pool.query('DELETE FROM pemupukan WHERE id = $1', [targetId]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// HARVESTING
app.get('/api/harvesting/:estate', async (req, res) => {
    try {
        const estate = req.params.estate;
        const monthly = await pool.query('SELECT * FROM harvesting_monthly WHERE estate = $1', [estate]);
        const daily = await pool.query('SELECT * FROM harvesting_daily WHERE estate = $1 ORDER BY date DESC', [estate]);
        res.json({ monthly: monthly.rows, daily: daily.rows });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/harvesting/monthly', async (req, res) => {
    try {
        const { estate, divisi, month, target_kg } = req.body;
        // Check if exists
        const check = await pool.query('SELECT id FROM harvesting_monthly WHERE estate = $1 AND divisi = $2 AND month = $3', [estate, divisi, month]);
        if (check.rows.length > 0) {
            return res.status(400).json({ error: `Rencana bulanan untuk Divisi ${divisi} pada bulan tersebut sudah ada!` });
        }

        const result = await pool.query(
            'INSERT INTO harvesting_monthly (estate, divisi, month, target_kg) VALUES ($1,$2,$3,$4) RETURNING id',
            [estate, divisi, month, target_kg]
        );
        res.json({ id: result.rows[0].id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/harvesting/monthly/:id', async (req, res) => {
    try {
        const { target_kg } = req.body;
        await pool.query('UPDATE harvesting_monthly SET target_kg = $1 WHERE id = $2', [target_kg, req.params.id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/harvesting/daily', async (req, res) => {
    try {
        const { date, estate, divisi, block, akp, est_janjang, est_kg, plan_pemanen, mandor, pusingan, allocated_trucks } = req.body;
        const result = await pool.query(
            'INSERT INTO harvesting_daily (date, estate, divisi, block, akp, est_janjang, est_kg, plan_pemanen, mandor, pusingan, realized_janjang, realized_pemanen, realized_kg, status, allocated_trucks) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,0,0,$11,$12) RETURNING id',
            [date, estate, divisi, block, akp, est_janjang, est_kg, plan_pemanen, mandor, pusingan, 'Open', allocated_trucks || '[]']
        );
        res.json({ id: result.rows[0].id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/harvesting/daily/:id', async (req, res) => {
    try {
        await pool.query('DELETE FROM harvesting_daily WHERE id = $1', [req.params.id]);
        // pushUpdate('harvesting_daily');
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/harvesting/daily/:id/realization', async (req, res) => {
    try {
        const { realized_janjang, realized_pemanen, realized_kg, realized_ha, status, ritase_list, date, block } = req.body;
        let targetId = parseInt(req.params.id);
        
        let curRes;
        if (!isNaN(targetId) && targetId > 0) {
            curRes = await pool.query('SELECT rowid, * FROM harvesting_daily WHERE id = $1', [targetId]);
        }
        
        // Fallback: match by date and block if ID is missing or null
        if (!curRes || curRes.rows.length === 0) {
            if (date && block) {
                curRes = await pool.query('SELECT rowid, * FROM harvesting_daily WHERE date = $1 AND block = $2', [date, block]);
            }
        }
        
        if (!curRes || curRes.rows.length === 0) {
            return res.status(404).json({ error: 'Harvesting daily row not found' });
        }
        const cur = curRes.rows[0];
        const actualId = cur.id || cur.rowid;

        const newJanjang = realized_janjang !== undefined ? parseFloat(realized_janjang) || 0 : (parseFloat(cur.realized_janjang) || 0);
        const newPemanen = realized_pemanen !== undefined ? parseInt(realized_pemanen) || 0 : (parseInt(cur.realized_pemanen) || 0);
        const newKg = realized_kg !== undefined ? parseFloat(realized_kg) || 0 : (parseFloat(cur.realized_kg) || 0);
        const newHa = realized_ha !== undefined ? parseFloat(realized_ha) || 0 : (parseFloat(cur.realized_ha) || 0);
        const newStatus = status || cur.status || 'In Progress';
        const newRitase = ritase_list !== undefined ? ritase_list : (cur.ritase_list || '[]');

        try {
            if (actualId) {
                await pool.query(
                    'UPDATE harvesting_daily SET id = COALESCE(id, $1), realized_janjang = $2, realized_pemanen = $3, realized_kg = $4, realized_ha = $5, status = $6, ritase_list = $7 WHERE (id = $8 OR rowid = $8)',
                    [actualId, newJanjang, newPemanen, newKg, newHa, newStatus, newRitase, actualId]
                );
            } else {
                await pool.query(
                    'UPDATE harvesting_daily SET realized_janjang = $1, realized_pemanen = $2, realized_kg = $3, realized_ha = $4, status = $5, ritase_list = $6 WHERE date = $7 AND block = $8',
                    [newJanjang, newPemanen, newKg, newHa, newStatus, newRitase, cur.date, cur.block]
                );
            }
        } catch (upErr) {
            console.warn('Full update failed, fallback to basic update:', upErr.message);
            try { await pool.query('ALTER TABLE harvesting_daily ADD COLUMN realized_ha REAL DEFAULT 0'); } catch(e){}
            try { await pool.query("ALTER TABLE harvesting_daily ADD COLUMN ritase_list TEXT DEFAULT '[]'"); } catch(e){}
            
            if (actualId) {
                await pool.query(
                    'UPDATE harvesting_daily SET realized_janjang = $1, realized_pemanen = $2, realized_kg = $3, status = $4 WHERE (id = $5 OR rowid = $5)',
                    [newJanjang, newPemanen, newKg, newStatus, actualId]
                );
            } else {
                await pool.query(
                    'UPDATE harvesting_daily SET realized_janjang = $1, realized_pemanen = $2, realized_kg = $3, status = $4 WHERE date = $5 AND block = $6',
                    [newJanjang, newPemanen, newKg, newStatus, cur.date, cur.block]
                );
            }
        }
        res.json({ success: true });
    } catch (err) {
        console.error('Realization update error:', err);
        res.status(500).json({ error: err.message });
    }
});

// TONASE HOURLY
app.get('/api/tonase/:mill/:date', async (req, res) => {
    try {
        const { mill, date } = req.params;
        const result = await pool.query('SELECT * FROM tonase_hourly WHERE ($1 = \'ALL\' OR mill = $1) AND date = $2', [mill, date]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// TONASE MONTHLY
app.get('/api/tonase/:mill/month/:month', async (req, res) => {
    try {
        const { mill, month } = req.params;
        // month format: YYYY-MM
        const result = await pool.query("SELECT * FROM tonase_hourly WHERE ($1 = 'ALL' OR mill = $1) AND date LIKE $2 || '%'", [mill, month]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// TONASE RANGE
app.get('/api/tonase/range/:mill/:startDate/:endDate', async (req, res) => {
    try {
        let { mill, startDate, endDate } = req.params;
        const norm = (d) => {
            if (!d) return '';
            d = String(d).trim();
            if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
            if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(d)) {
                const p = d.split('/');
                return `${p[2]}-${p[0].padStart(2, '0')}-${p[1].padStart(2, '0')}`;
            }
            if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(d)) {
                const p = d.split('-');
                return `${p[2]}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`;
            }
            return d;
        };
        startDate = norm(startDate);
        endDate = norm(endDate);
        const result = await pool.query("SELECT * FROM tonase_hourly WHERE ($1 = 'ALL' OR mill = $1) AND date >= $2 AND date <= $3 ORDER BY date ASC, time_hour ASC", [mill, startDate, endDate]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/tonase/plan', async (req, res) => {
    try {
        const { date, mill, entries } = req.body;
        
        // Deduplicate entries (take LAST occurrence) to bypass client-side cache bugs
        const uniqueMap = new Map();
        for (let item of entries) {
            const key = `${item.estate}_${item.time_hour}`;
            uniqueMap.set(key, item); // Overwrites, so last wins
        }
        const uniqueEntries = Array.from(uniqueMap.values());
        
        for (let item of uniqueEntries) {
            const check = await pool.query('SELECT id FROM tonase_hourly WHERE date=$1 AND mill=$2 AND estate=$3 AND time_hour=$4', [date, mill, item.estate, item.time_hour]);
            if (check.rows.length > 0) {
                await pool.query('UPDATE tonase_hourly SET target_kg=$1 WHERE date=$2 AND mill=$3 AND estate=$4 AND time_hour=$5', [item.target_kg || 0, date, mill, item.estate, item.time_hour]);
            } else {
                await pool.query('INSERT INTO tonase_hourly (date, mill, estate, time_hour, target_kg) VALUES ($1,$2,$3,$4,$5)', [date, mill, item.estate, item.time_hour, item.target_kg || 0]);
            }
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/tonase/realization', async (req, res) => {
    try {
        const { date, mill, entries } = req.body;
        
        // Deduplicate entries (take LAST occurrence) to bypass client-side cache bugs
        const uniqueMap = new Map();
        for (let item of entries) {
            const key = `${item.estate}_${item.time_hour}`;
            uniqueMap.set(key, item); // Overwrites, so last wins
        }
        const uniqueEntries = Array.from(uniqueMap.values());
        
        for (let item of uniqueEntries) {
            const check = await pool.query('SELECT id FROM tonase_hourly WHERE date=$1 AND mill=$2 AND estate=$3 AND time_hour=$4', [date, mill, item.estate, item.time_hour]);
            if (check.rows.length > 0) {
                await pool.query('UPDATE tonase_hourly SET realized_kg=$1, realized_trip=$2 WHERE date=$3 AND mill=$4 AND estate=$5 AND time_hour=$6', [item.realized_kg || 0, item.realized_trip || 0, date, mill, item.estate, item.time_hour]);
            } else {
                await pool.query('INSERT INTO tonase_hourly (date, mill, estate, time_hour, realized_kg, realized_trip) VALUES ($1,$2,$3,$4,$5,$6)', [date, mill, item.estate, item.time_hour, item.realized_kg || 0, item.realized_trip || 0]);
            }
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// DAILY MONITORING ROUTES
app.get('/api/daily-monitor/:mill/:date', async (req, res) => {
    try {
        const { mill, date } = req.params;
        const month = date.substring(0, 7);
        const lf = await pool.query('SELECT * FROM lf_received_daily WHERE mill=$1 AND date=$2', [mill, date]);
        const efb = await pool.query('SELECT * FROM efb_transport_daily WHERE mill=$1 AND date=$2', [mill, date]);
        const despatch = await pool.query('SELECT * FROM despatch_daily WHERE mill=$1 AND date=$2', [mill, date]);
        const config = await pool.query('SELECT * FROM mill_daily_config WHERE mill=$1 AND date=$2', [mill, date]);
        
        const efb_mtd = await pool.query("SELECT estate, SUM(tonase) as tonase_mtd, SUM(target) as target_mtd, SUM(trip) as trip_mtd FROM efb_transport_daily WHERE mill=$1 AND date LIKE $2 || '%' AND date <= $3 GROUP BY estate", [mill, month, date]);
        
        res.json({
            lf: lf.rows,
            efb: efb.rows,
            efb_mtd: efb_mtd.rows,
            despatch: despatch.rows,
            config: config.rows[0] || null
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/efb-historical/:mill/:startDate/:endDate', async (req, res) => {
    try {
        const { mill, startDate, endDate } = req.params;
        const result = await pool.query(`
            SELECT date, estate, SUM(tonase) as actual, SUM(target) as target
            FROM efb_transport_daily 
            WHERE mill=$1 AND date >= $2 AND date <= $3 
            GROUP BY date, estate
            ORDER BY date ASC
        `, [mill, startDate, endDate]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/daily-monitor/lf-range/:mill/:startDate/:endDate', async (req, res) => {
    try {
        let { mill, startDate, endDate } = req.params;
        const norm = (d) => {
            if (!d) return '';
            d = String(d).trim();
            if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
            if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(d)) {
                const p = d.split('/');
                return `${p[2]}-${p[0].padStart(2, '0')}-${p[1].padStart(2, '0')}`;
            }
            if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(d)) {
                const p = d.split('-');
                return `${p[2]}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`;
            }
            return d;
        };
        startDate = norm(startDate);
        endDate = norm(endDate);
        const result = await pool.query("SELECT * FROM lf_received_daily WHERE mill = $1 AND date >= $2 AND date <= $3 ORDER BY date ASC, estate ASC", [mill, startDate, endDate]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/daily-monitor/:mill/latest-efb-target', async (req, res) => {
    try {
        const { mill } = req.params;
        const date = req.query.date;
        const query = `
            SELECT estate, target 
            FROM efb_transport_daily e1
            WHERE mill = $1 AND date < $2
            AND date = (
                SELECT MAX(date) 
                FROM efb_transport_daily e2 
                WHERE e2.mill = e1.mill AND e2.estate = e1.estate AND e2.target IS NOT NULL AND e2.target > 0 AND e2.date < $2
            )
        `;
        const result = await pool.query(query, [mill, date]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/daily-monitor/lf', async (req, res) => {
    try {
        const { date, mill, entries } = req.body;
        for (let item of entries) {
            const check = await pool.query('SELECT id FROM lf_received_daily WHERE date=$1 AND mill=$2 AND estate=$3', [date, mill, item.estate]);
            if (check.rows.length > 0) {
                await pool.query('UPDATE lf_received_daily SET actual_lf_tonase=$1, actual_ffb_tonase=$2 WHERE date=$3 AND mill=$4 AND estate=$5', [item.actual_lf_tonase || 0, item.actual_ffb_tonase || 0, date, mill, item.estate]);
            } else {
                await pool.query('INSERT INTO lf_received_daily (date, mill, estate, actual_lf_tonase, actual_ffb_tonase) VALUES ($1,$2,$3,$4,$5)', [date, mill, item.estate, item.actual_lf_tonase || 0, item.actual_ffb_tonase || 0]);
            }
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/daily-monitor/efb', async (req, res) => {
    try {
        const { date, mill, entries } = req.body;
        for (let item of entries) {
            const check = await pool.query('SELECT * FROM efb_transport_daily WHERE date=$1 AND mill=$2 AND estate=$3', [date, mill, item.estate]);
            if (check.rows.length > 0) {
                const e = check.rows[0];
                const newTonase = item.tonase !== undefined ? item.tonase : e.tonase;
                const newTrip = item.trip !== undefined ? item.trip : e.trip;
                const newTarget = item.target !== undefined ? item.target : e.target;
                await pool.query('UPDATE efb_transport_daily SET tonase=$1, trip=$2, target=$3 WHERE date=$4 AND mill=$5 AND estate=$6', [newTonase, newTrip, newTarget, date, mill, item.estate]);
            } else {
                await pool.query('INSERT INTO efb_transport_daily (date, mill, estate, tonase, trip, target) VALUES ($1,$2,$3,$4,$5,$6)', [date, mill, item.estate, item.tonase || 0, item.trip || 0, item.target || 0]);
            }
        }
        res.json({ success: true });
    } catch (err) {
        console.error("EFB SAVE ERROR:", err);
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/daily-monitor/despatch', async (req, res) => {
    try {
        const { date, mill, entries } = req.body;
        for (let item of entries) {
            const check = await pool.query('SELECT id FROM despatch_daily WHERE date=$1 AND mill=$2 AND product=$3', [date, mill, item.product]);
            if (check.rows.length > 0) {
                await pool.query('UPDATE despatch_daily SET trip=$1, tonase=$2 WHERE date=$3 AND mill=$4 AND product=$5', [item.trip || 0, item.tonase || 0, date, mill, item.product]);
            } else {
                await pool.query('INSERT INTO despatch_daily (date, mill, product, trip, tonase) VALUES ($1,$2,$3,$4,$5)', [date, mill, item.product, item.trip || 0, item.tonase || 0]);
            }
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/daily-monitor/config', async (req, res) => {
    try {
        const { date, mill, is_processing, efb_ratio, sisa_kemarin_jjk, is_locked } = req.body;
        const check = await pool.query('SELECT id FROM mill_daily_config WHERE date=$1 AND mill=$2', [date, mill]);
        if (check.rows.length > 0) {
            let query = 'UPDATE mill_daily_config SET is_processing=$1, efb_ratio=$2, sisa_kemarin_jjk=$3';
            let params = [is_processing || 0, efb_ratio || 0, sisa_kemarin_jjk || 0];
            if (is_locked !== undefined) {
                query += ', is_locked=$4';
                params.push(is_locked ? 1 : 0);
                params.push(date, mill);
                query += ' WHERE date=$5 AND mill=$6';
            } else {
                params.push(date, mill);
                query += ' WHERE date=$4 AND mill=$5';
            }
            await pool.query(query, params);
        } else {
            await pool.query('INSERT INTO mill_daily_config (date, mill, is_processing, efb_ratio, sisa_kemarin_jjk, is_locked) VALUES ($1,$2,$3,$4,$5,$6)', [date, mill, is_processing || 0, efb_ratio || 0, sisa_kemarin_jjk || 0, is_locked ? 1 : 0]);
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


// --- NEW MODULES: PROCESSING, WATER, FFB QUALITY ---


// PROCESSING MONTHLY (ALL LIQUID & FFA FOR A MONTH)
app.get('/api/processing/monthly/:mill/:month', async (req, res) => {
    try {
        const { mill, month } = req.params;
        const liquidResult = await pool.query("SELECT * FROM processing_liquid WHERE mill = $1 AND date LIKE $2 || '%' ORDER BY date ASC, time_hour ASC", [mill, month]);
        const ffaResult = await pool.query("SELECT * FROM processing_ffa WHERE mill = $1 AND date LIKE $2 || '%' ORDER BY date ASC, time_hour ASC", [mill, month]);
        res.json({
            liquid: liquidResult.rows,
            ffa: ffaResult.rows
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// PROCESSING DELETE
app.delete('/api/processing/liquid/:id', async (req, res) => {
    try {
        await pool.query('DELETE FROM processing_liquid WHERE id=$1', [req.params.id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/processing/ffa/:id', async (req, res) => {
    try {
        await pool.query('DELETE FROM processing_ffa WHERE id=$1', [req.params.id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/processing/smoke-density/:id', async (req, res) => {
    try {
        await pool.query('DELETE FROM processing_smoke_density WHERE id=$1', [req.params.id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});
// PROCESSING LIQUID
app.get('/api/processing/liquid/:mill/:date', async (req, res) => {
    try {
        const { mill, date } = req.params;
        const result = await pool.query('SELECT * FROM processing_liquid WHERE mill = $1 AND date = $2', [mill, date]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/processing/liquid', async (req, res) => {
    try {
        const { date, mill, entries } = req.body;
        for (let item of entries) {
            const check = await pool.query('SELECT id FROM processing_liquid WHERE date=$1 AND mill=$2 AND time_hour=$3', [date, mill, item.time_hour]);
            if (check.rows.length > 0) {
                await pool.query(`UPDATE processing_liquid SET 
                    cot_oil=$1, cot_water=$2, cot_temp=$3, cot_sludge=$4, cot_solid=$5,
                    cst1_oil=$6, cst1_water=$7, cst1_temp=$8, cst1_sludge=$9, cst1_solid=$10, cst1_level_minyak=$11,
                    sludge_tank_oil=$12, sludge_tank_water=$13, sludge_tank_temp=$14, sludge_tank_sludge=$15, sludge_tank_solid=$16
                    WHERE date=$17 AND mill=$18 AND time_hour=$19`, 
                    [item.cot_oil, item.cot_water, item.cot_temp, item.cot_sludge, item.cot_solid,
                     item.cst1_oil, item.cst1_water, item.cst1_temp, item.cst1_sludge, item.cst1_solid, item.cst1_level_minyak,
                     item.sludge_tank_oil, item.sludge_tank_water, item.sludge_tank_temp, item.sludge_tank_sludge, item.sludge_tank_solid,
                     date, mill, item.time_hour]);
            } else {
                await pool.query(`INSERT INTO processing_liquid (
                    date, mill, time_hour,
                    cot_oil, cot_water, cot_temp, cot_sludge, cot_solid,
                    cst1_oil, cst1_water, cst1_temp, cst1_sludge, cst1_solid, cst1_level_minyak,
                    sludge_tank_oil, sludge_tank_water, sludge_tank_temp, sludge_tank_sludge, sludge_tank_solid
                ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`, 
                    [date, mill, item.time_hour,
                     item.cot_oil, item.cot_water, item.cot_temp, item.cot_sludge, item.cot_solid,
                     item.cst1_oil, item.cst1_water, item.cst1_temp, item.cst1_sludge, item.cst1_solid, item.cst1_level_minyak,
                     item.sludge_tank_oil, item.sludge_tank_water, item.sludge_tank_temp, item.sludge_tank_sludge, item.sludge_tank_solid]);
            }
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// PROCESSING FFA
app.get('/api/processing/ffa/:mill/:date', async (req, res) => {
    try {
        const { mill, date } = req.params;
        const result = await pool.query('SELECT * FROM processing_ffa WHERE mill = $1 AND date = $2', [mill, date]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/processing/ffa', async (req, res) => {
    try {
        const { date, mill, entries } = req.body;
        for (let item of entries) {
            const check = await pool.query('SELECT id FROM processing_ffa WHERE date=$1 AND mill=$2 AND time_hour=$3', [date, mill, item.time_hour]);
            if (check.rows.length > 0) {
                await pool.query(`UPDATE processing_ffa SET ffa=$1, moist=$2, ffa_b=$3, moist_b=$4, dirt_b=$5, ffa_a=$6, moist_a=$7, dirt_a=$8 WHERE date=$9 AND mill=$10 AND time_hour=$11`, 
                    [item.ffa, item.moist, item.ffa_b, item.moist_b, item.dirt_b, item.ffa_a, item.moist_a, item.dirt_a, date, mill, item.time_hour]);
            } else {
                await pool.query(`INSERT INTO processing_ffa (date, mill, time_hour, ffa, moist, ffa_b, moist_b, dirt_b, ffa_a, moist_a, dirt_a) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, 
                    [date, mill, item.time_hour, item.ffa, item.moist, item.ffa_b, item.moist_b, item.dirt_b, item.ffa_a, item.moist_a, item.dirt_a]);
            }
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// PROCESSING SMOKE DENSITY CHIMNEY BOILER
let smokeDensityTableReady = false;
async function ensureSmokeDensityTable() {
    if (smokeDensityTableReady) return;
    await pool.query(`CREATE TABLE IF NOT EXISTS processing_smoke_density (
        id SERIAL PRIMARY KEY,
        date TEXT,
        mill TEXT,
        boiler_no INTEGER,
        time_slot TEXT,
        opacity REAL
    )`);
    smokeDensityTableReady = true;
}

app.get('/api/processing/smoke-density', async (req, res) => {
    try {
        await ensureSmokeDensityTable();
        const mill = req.query.mill || 'Bunga Tanjung Mill';
        const startDate = req.query.startDate || req.query.date;
        const endDate = req.query.endDate || startDate;
        const boilerNo = req.query.boilerNo;

        let query = 'SELECT * FROM processing_smoke_density WHERE mill = $1';
        let params = [mill];
        let paramIdx = 2;

        if (startDate && endDate) {
            query += ` AND date >= $${paramIdx++} AND date <= $${paramIdx++}`;
            params.push(startDate, endDate);
        } else if (startDate) {
            query += ` AND date = $${paramIdx++}`;
            params.push(startDate);
        }

        if (boilerNo && String(boilerNo).toLowerCase() !== 'all') {
            const boilers = String(boilerNo)
                .split(',')
                .map(b => parseInt(b.trim(), 10))
                .filter(b => !isNaN(b));
            if (boilers.length === 1) {
                query += ` AND boiler_no = $${paramIdx++}`;
                params.push(boilers[0]);
            } else if (boilers.length > 1) {
                const placeholders = boilers.map(() => `$${paramIdx++}`).join(',');
                query += ` AND boiler_no IN (${placeholders})`;
                params.push(...boilers);
            }
        }

        query += ' ORDER BY date ASC, time_slot ASC, boiler_no ASC';
        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/processing/smoke-density', async (req, res) => {
    try {
        await ensureSmokeDensityTable();
        const { date, mill, boiler_no, time_slot, opacity, entries } = req.body;
        const items = Array.isArray(entries) ? entries : [{ date, boiler_no, time_slot, opacity }];

        for (let item of items) {
            const rowDate = item.date || date;
            const rowBoiler = parseInt(item.boiler_no !== undefined ? item.boiler_no : boiler_no, 10);
            const rowTime = item.time_slot || time_slot;
            const rowOpacity = item.opacity !== undefined && item.opacity !== '' && item.opacity !== null ? parseFloat(item.opacity) : null;

            if (!rowDate || !mill || isNaN(rowBoiler) || !rowTime) continue;

            const check = await pool.query(
                'SELECT id FROM processing_smoke_density WHERE date=$1 AND mill=$2 AND boiler_no=$3 AND time_slot=$4',
                [rowDate, mill, rowBoiler, rowTime]
            );
            if (check.rows.length > 0) {
                await pool.query(
                    'UPDATE processing_smoke_density SET opacity=$1 WHERE id=$2',
                    [rowOpacity, check.rows[0].id]
                );
            } else {
                await pool.query(
                    'INSERT INTO processing_smoke_density (date, mill, boiler_no, time_slot, opacity) VALUES ($1, $2, $3, $4, $5)',
                    [rowDate, mill, rowBoiler, rowTime, rowOpacity]
                );
            }
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// WATER ANALYSIS
app.get('/api/water/:mill/:date', async (req, res) => {
    try {
        const { mill, date } = req.params;
        const result = await pool.query('SELECT * FROM water_analysis WHERE mill = $1 AND date = $2', [mill, date]);
        res.json(result.rows[0] || null);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// WATER BOILER HOURLY
app.get('/api/water_boiler/:mill/:date', async (req, res) => {
    try {
        const { mill, date } = req.params;
        const result = await pool.query('SELECT * FROM water_boiler_hourly WHERE mill = $1 AND date = $2 ORDER BY time_hour ASC', [mill, date]);
        
        // Calculate averages
        let avg = {
            ph: 0, tds: 0, palkanity: 0, malkanity: 0, oalkanity: 0,
            thardness: 0, silica: 0, phospate: 0, sulfite: 0, chloride: 0
        };
        let count = {
            ph: 0, tds: 0, palkanity: 0, malkanity: 0, oalkanity: 0,
            thardness: 0, silica: 0, phospate: 0, sulfite: 0, chloride: 0
        };
        
        result.rows.forEach(row => {
            Object.keys(avg).forEach(k => {
                if (row[k] !== null && !isNaN(row[k])) {
                    avg[k] += parseFloat(row[k]);
                    count[k]++;
                }
            });
        });
        
        Object.keys(avg).forEach(k => {
            avg[k] = count[k] > 0 ? (avg[k] / count[k]).toFixed(2) : null;
        });

        res.json({
            hourly: result.rows,
            average: avg
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});
// DASHBOARD MONTHLY WATER
app.get('/api/water/dashboard/month/:mill/:month', async (req, res) => {
    try {
        const { mill, month } = req.params;
        
        // 1. Get water_analysis for the whole month
        const waterAnalysisResult = await pool.query("SELECT * FROM water_analysis WHERE mill = $1 AND date LIKE $2 || '%' ORDER BY date ASC", [mill, month]);
        
        // 2. Get water_boiler_hourly for the whole month
        const boilerResult = await pool.query("SELECT * FROM water_boiler_hourly WHERE mill = $1 AND date LIKE $2 || '%' ORDER BY date ASC", [mill, month]);
        
        // 3. Process boiler to get daily averages
        const boilerDaily = {};
        boilerResult.rows.forEach(row => {
            const d = row.date;
            if(!boilerDaily[d]) {
                boilerDaily[d] = {
                    ph: 0, tds: 0, palkanity: 0, malkanity: 0, oalkanity: 0,
                    thardness: 0, silica: 0, phospate: 0, sulfite: 0, chloride: 0,
                    count: { ph: 0, tds: 0, palkanity: 0, malkanity: 0, oalkanity: 0, thardness: 0, silica: 0, phospate: 0, sulfite: 0, chloride: 0 }
                };
            }
            
            const params = ['ph', 'tds', 'palkanity', 'malkanity', 'oalkanity', 'thardness', 'silica', 'phospate', 'sulfite', 'chloride'];
            params.forEach(p => {
                let v = parseFloat(row[p]);
                if (!isNaN(v) && v !== null && row[p] !== '') {
                    boilerDaily[d][p] += v;
                    boilerDaily[d].count[p]++;
                }
            });
        });
        
        const boilerAverages = {};
        Object.keys(boilerDaily).forEach(d => {
            boilerAverages[d] = {};
            const params = ['ph', 'tds', 'palkanity', 'malkanity', 'oalkanity', 'thardness', 'silica', 'phospate', 'sulfite', 'chloride'];
            params.forEach(p => {
                boilerAverages[d][p] = boilerDaily[d].count[p] > 0 ? (boilerDaily[d][p] / boilerDaily[d].count[p]).toFixed(2) : '-';
            });
        });
        
        res.json({
            water_analysis: waterAnalysisResult.rows,
            boiler_averages: boilerAverages
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/water_boiler', async (req, res) => {
    try {
        const { date, mill, time_hour, data } = req.body;
        
        const check = await pool.query('SELECT id FROM water_boiler_hourly WHERE date=$1 AND mill=$2 AND time_hour=$3', [date, mill, time_hour]);
        if (check.rows.length > 0) {
            await pool.query(`UPDATE water_boiler_hourly SET 
                ph=$1, tds=$2, palkanity=$3, malkanity=$4, oalkanity=$5,
                thardness=$6, silica=$7, phospate=$8, sulfite=$9, chloride=$10
                WHERE date=$11 AND mill=$12 AND time_hour=$13`, 
                [data.ph, data.tds, data.palkanity, data.malkanity, data.oalkanity,
                 data.thardness, data.silica, data.phospate, data.sulfite, data.chloride,
                 date, mill, time_hour]);
        } else {
            await pool.query(`INSERT INTO water_boiler_hourly (
                date, mill, time_hour,
                ph, tds, palkanity, malkanity, oalkanity,
                thardness, silica, phospate, sulfite, chloride
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
            [date, mill, time_hour,
             data.ph, data.tds, data.palkanity, data.malkanity, data.oalkanity,
             data.thardness, data.silica, data.phospate, data.sulfite, data.chloride]);
        }
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/water', async (req, res) => {
    try {
        const { date, mill, data } = req.body;
        const check = await pool.query('SELECT id FROM water_analysis WHERE date=$1 AND mill=$2', [date, mill]);
        if (check.rows.length > 0) {
            await pool.query(`UPDATE water_analysis SET 
                raw_ph=$1, raw_tds=$2, raw_thardness=$3, raw_silica=$4, raw_turbidity=$5, raw_cloride=$6,
                wtp_ph=$7, wtp_tds=$8, wtp_turbidity=$9, wtp_cloride=$10,
                sand_ph=$11, sand_tds=$12, sand_turbidity=$13, sand_cloride=$14,
                cation_ph=$15, cation_tds=$16, cation_thardness=$17,
                anion_ph=$18, anion_tds=$19, anion_silica=$20,
                feed_ph=$21, feed_tds=$22, feed_thardness=$23, feed_silica=$24, feed_cloride=$25,
                boiler2j_ph=$26, boiler2j_tds=$27, boiler2j_palkanity=$28, boiler2j_malkanity=$29, boiler2j_oalkanity=$30, boiler2j_thardness=$31, boiler2j_silica=$32, boiler2j_phospate=$33, boiler2j_sulfite=$34, boiler2j_chloride=$35,
                boiler_proses_ph=$36, boiler_proses_tds=$37, boiler_proses_phospate=$38, boiler_proses_sulfite=$39
                WHERE date=$40 AND mill=$41`, 
                [data.raw_ph, data.raw_tds, data.raw_thardness, data.raw_silica, data.raw_turbidity, data.raw_cloride,
                 data.wtp_ph, data.wtp_tds, data.wtp_turbidity, data.wtp_cloride,
                 data.sand_ph, data.sand_tds, data.sand_turbidity, data.sand_cloride,
                 data.cation_ph, data.cation_tds, data.cation_thardness,
                 data.anion_ph, data.anion_tds, data.anion_silica,
                 data.feed_ph, data.feed_tds, data.feed_thardness, data.feed_silica, data.feed_cloride,
                 data.boiler2j_ph, data.boiler2j_tds, data.boiler2j_palkanity, data.boiler2j_malkanity, data.boiler2j_oalkanity, data.boiler2j_thardness, data.boiler2j_silica, data.boiler2j_phospate, data.boiler2j_sulfite, data.boiler2j_chloride,
                 data.boiler_proses_ph, data.boiler_proses_tds, data.boiler_proses_phospate, data.boiler_proses_sulfite,
                 date, mill]);
        } else {
            await pool.query(`INSERT INTO water_analysis (
                date, mill,
                raw_ph, raw_tds, raw_thardness, raw_silica, raw_turbidity, raw_cloride,
                wtp_ph, wtp_tds, wtp_turbidity, wtp_cloride,
                sand_ph, sand_tds, sand_turbidity, sand_cloride,
                cation_ph, cation_tds, cation_thardness,
                anion_ph, anion_tds, anion_silica,
                feed_ph, feed_tds, feed_thardness, feed_silica, feed_cloride,
                boiler2j_ph, boiler2j_tds, boiler2j_palkanity, boiler2j_malkanity, boiler2j_oalkanity, boiler2j_thardness, boiler2j_silica, boiler2j_phospate, boiler2j_sulfite, boiler2j_chloride,
                boiler_proses_ph, boiler_proses_tds, boiler_proses_phospate, boiler_proses_sulfite
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41)`, 
                [date, mill,
                 data.raw_ph, data.raw_tds, data.raw_thardness, data.raw_silica, data.raw_turbidity, data.raw_cloride,
                 data.wtp_ph, data.wtp_tds, data.wtp_turbidity, data.wtp_cloride,
                 data.sand_ph, data.sand_tds, data.sand_turbidity, data.sand_cloride,
                 data.cation_ph, data.cation_tds, data.cation_thardness,
                 data.anion_ph, data.anion_tds, data.anion_silica,
                 data.feed_ph, data.feed_tds, data.feed_thardness, data.feed_silica, data.feed_cloride,
                 data.boiler2j_ph, data.boiler2j_tds, data.boiler2j_palkanity, data.boiler2j_malkanity, data.boiler2j_oalkanity, data.boiler2j_thardness, data.boiler2j_silica, data.boiler2j_phospate, data.boiler2j_sulfite, data.boiler2j_chloride,
                 data.boiler_proses_ph, data.boiler_proses_tds, data.boiler_proses_phospate, data.boiler_proses_sulfite]);
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// FFB QUALITY
app.get('/api/ffb_quality/:mill/:date', async (req, res) => {
    try {
        const { mill, date } = req.params;
        const result = await pool.query('SELECT * FROM ffb_quality WHERE mill = $1 AND date = $2 ORDER BY id ASC', [mill, date]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/ffb_quality/month/:mill/:month', async (req, res) => {
    try {
        const { mill, month } = req.params;
        const result = await pool.query("SELECT * FROM ffb_quality WHERE mill = $1 AND date LIKE $2 || '%' ORDER BY date ASC", [mill, month]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/ffb_quality/range/:mill/:startDate/:endDate', async (req, res) => {
    try {
        const { mill, startDate, endDate } = req.params;
        const result = await pool.query("SELECT * FROM ffb_quality WHERE mill = $1 AND date >= $2 AND date <= $3 ORDER BY date ASC, id ASC", [mill, startDate, endDate]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/ffb_quality/add', async (req, res) => {
    try {
        const { date, mill, estate, divisi, blok, no_truck, bg_gram, bd_gram, bd_percent, t_segar_gram, t_segar_percent, busuk_gram, busuk_percent, sampah_gram, sampah_percent } = req.body;
        const result = await pool.query(`INSERT INTO ffb_quality (
            date, mill, estate, divisi, blok, no_truck,
            bg_gram, bd_gram, bd_percent,
            t_segar_gram, t_segar_percent,
            busuk_gram, busuk_percent,
            sampah_gram, sampah_percent
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [date, mill, estate, divisi || '', blok || '', no_truck,
         parseFloat(bg_gram) || 0, parseFloat(bd_gram) || 0, parseFloat(bd_percent) || 0,
         parseFloat(t_segar_gram) || 0, parseFloat(t_segar_percent) || 0,
         parseFloat(busuk_gram) || 0, parseFloat(busuk_percent) || 0,
         parseFloat(sampah_gram) || 0, parseFloat(sampah_percent) || 0]);
        res.json({ success: true, id: result.rows[0]?.id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/ffb_quality/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { date, mill, estate, divisi, blok, no_truck, bg_gram, bd_gram, bd_percent, t_segar_gram, t_segar_percent, busuk_gram, busuk_percent, sampah_gram, sampah_percent } = req.body;
        await pool.query(`UPDATE ffb_quality SET
            date = $1, estate = $2, divisi = $3, blok = $4, no_truck = $5,
            bg_gram = $6, bd_gram = $7, bd_percent = $8,
            t_segar_gram = $9, t_segar_percent = $10,
            busuk_gram = $11, busuk_percent = $12,
            sampah_gram = $13, sampah_percent = $14
            WHERE id = $15`,
        [date, estate, divisi || '', blok || '', no_truck,
         parseFloat(bg_gram) || 0, parseFloat(bd_gram) || 0, parseFloat(bd_percent) || 0,
         parseFloat(t_segar_gram) || 0, parseFloat(t_segar_percent) || 0,
         parseFloat(busuk_gram) || 0, parseFloat(busuk_percent) || 0,
         parseFloat(sampah_gram) || 0, parseFloat(sampah_percent) || 0, id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/ffb_quality/update/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { date, mill, estate, divisi, blok, no_truck, bg_gram, bd_gram, bd_percent, t_segar_gram, t_segar_percent, busuk_gram, busuk_percent, sampah_gram, sampah_percent } = req.body;
        await pool.query(`UPDATE ffb_quality SET
            date = $1, estate = $2, divisi = $3, blok = $4, no_truck = $5,
            bg_gram = $6, bd_gram = $7, bd_percent = $8,
            t_segar_gram = $9, t_segar_percent = $10,
            busuk_gram = $11, busuk_percent = $12,
            sampah_gram = $13, sampah_percent = $14
            WHERE id = $15`,
        [date, estate, divisi || '', blok || '', no_truck,
         parseFloat(bg_gram) || 0, parseFloat(bd_gram) || 0, parseFloat(bd_percent) || 0,
         parseFloat(t_segar_gram) || 0, parseFloat(t_segar_percent) || 0,
         parseFloat(busuk_gram) || 0, parseFloat(busuk_percent) || 0,
         parseFloat(sampah_gram) || 0, parseFloat(sampah_percent) || 0, id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/ffb_quality/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const targetId = parseInt(id) || id;
        const result = await pool.query('DELETE FROM ffb_quality WHERE id = $1', [targetId]);
        res.json({ success: true, rowCount: result?.rowCount || 0 });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/ffb_quality/delete/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const targetId = parseInt(id) || id;
        const result = await pool.query('DELETE FROM ffb_quality WHERE id = $1', [targetId]);
        res.json({ success: true, rowCount: result?.rowCount || 0 });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/ffb_quality/delete_item', async (req, res) => {
    try {
        const { id, date, mill, estate, divisi, blok, no_truck } = req.body;
        let deleted = false;
        if (id) {
            const r = await pool.query('DELETE FROM ffb_quality WHERE id = $1', [parseInt(id) || id]);
            if (r && r.rowCount > 0) deleted = true;
        }
        if (!deleted) {
            try {
                if (process.env.DATABASE_URL) {
                    let q = 'DELETE FROM ffb_quality WHERE ctid IN (SELECT ctid FROM ffb_quality WHERE date = $1 AND estate = $2';
                    let params = [date, estate];
                    if (no_truck) {
                        params.push(no_truck);
                        q += ` AND no_truck = $${params.length}`;
                    }
                    q += ' LIMIT 1)';
                    await pool.query(q, params);
                } else {
                    let q = 'DELETE FROM ffb_quality WHERE rowid IN (SELECT rowid FROM ffb_quality WHERE date = ? AND estate = ?';
                    let params = [date, estate];
                    if (no_truck) {
                        params.push(no_truck);
                        q += ' AND no_truck = ?';
                    }
                    q += ' LIMIT 1)';
                    await pool.query(q, params);
                }
            } catch (errQ) {
                const check = await pool.query('SELECT id FROM ffb_quality WHERE date = $1 AND estate = $2 ORDER BY id DESC LIMIT 1', [date, estate]);
                if (check.rows.length > 0 && check.rows[0].id) {
                    await pool.query('DELETE FROM ffb_quality WHERE id = $1', [check.rows[0].id]);
                }
            }
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/ffb_quality', async (req, res) => {
    if (req.body && !req.body.entries && req.body.estate) {
        // Single row insert fallback
        try {
            const item = req.body;
            const result = await pool.query(`INSERT INTO ffb_quality (
                date, mill, estate, divisi, blok, no_truck,
                bg_gram, bd_gram, bd_percent,
                t_segar_gram, t_segar_percent,
                busuk_gram, busuk_percent,
                sampah_gram, sampah_percent
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`, 
            [item.date, item.mill, item.estate, item.divisi || '', item.blok || '', item.no_truck,
             parseFloat(item.bg_gram) || 0, parseFloat(item.bd_gram) || 0, parseFloat(item.bd_percent) || 0,
             parseFloat(item.t_segar_gram) || 0, parseFloat(item.t_segar_percent) || 0,
             parseFloat(item.busuk_gram) || 0, parseFloat(item.busuk_percent) || 0,
             parseFloat(item.sampah_gram) || 0, parseFloat(item.sampah_percent) || 0]);
            return res.json({ success: true, id: result.rows[0]?.id });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    }

    const client = await pool.connect();
    try {
        const { date, mill, entries } = req.body;
        
        await client.query('BEGIN');
        await client.query('DELETE FROM ffb_quality WHERE mill=$1 AND date=$2', [mill, date]);
        
        if (Array.isArray(entries)) {
            for (let item of entries) {
                if (item.estate) {
                    await client.query(`INSERT INTO ffb_quality (
                        date, mill, estate, divisi, blok, no_truck,
                        bg_gram, bd_gram, bd_percent,
                        t_segar_gram, t_segar_percent,
                        busuk_gram, busuk_percent,
                        sampah_gram, sampah_percent
                    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`, 
                    [date, mill, item.estate, item.divisi || '', item.blok || '', item.no_truck,
                     item.bg_gram, item.bd_gram, item.bd_percent,
                     item.t_segar_gram, item.t_segar_percent,
                     item.busuk_gram, item.busuk_percent,
                     item.sampah_gram, item.sampah_percent]);
                }
            }
        }
        await client.query('COMMIT');
        res.json({ success: true });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

// FFB CROP QUALITY
app.get('/api/ffb_crop_quality/:mill/:date', async (req, res) => {
    try {
        const { mill, date } = req.params;
        const result = await pool.query('SELECT * FROM ffb_crop_quality WHERE mill = $1 AND date = $2 ORDER BY id ASC', [mill, date]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/ffb_crop_quality/month/:mill/:month', async (req, res) => {
    try {
        const { mill, month } = req.params;
        const result = await pool.query("SELECT * FROM ffb_crop_quality WHERE mill = $1 AND date LIKE $2 || '%' ORDER BY date ASC", [mill, month]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/ffb_crop_quality/range/:mill/:startDate/:endDate', async (req, res) => {
    try {
        let { mill, startDate, endDate } = req.params;
        const norm = (d) => {
            if (!d) return '';
            d = String(d).trim();
            if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
            if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(d)) {
                const p = d.split('/');
                return `${p[2]}-${p[0].padStart(2, '0')}-${p[1].padStart(2, '0')}`;
            }
            if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(d)) {
                const p = d.split('-');
                return `${p[2]}-${p[1].padStart(2, '0')}-${p[0].padStart(2, '0')}`;
            }
            return d;
        };
        startDate = norm(startDate);
        endDate = norm(endDate);
        const result = await pool.query("SELECT * FROM ffb_crop_quality WHERE mill = $1 AND date >= $2 AND date <= $3 ORDER BY date ASC, id ASC", [mill, startDate, endDate]);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/ffb_crop_quality/add', async (req, res) => {
    try {
        const { date, mill, estate, time_check, sp_no, divisi, blok, no_truck, net_ffb_kg, unripe, underripe, normal_ripe, over_ripe, empty_bunch, long_stalk, rat_damage, total_janjang } = req.body;
        const result = await pool.query(`INSERT INTO ffb_crop_quality (
            date, mill, estate, time_check, sp_no, divisi, blok, no_truck, net_ffb_kg,
            unripe, underripe, normal_ripe, over_ripe, empty_bunch, long_stalk, rat_damage, total_janjang
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`, 
        [date, mill, estate, time_check || '', sp_no || '', divisi || '', blok || '', no_truck, parseFloat(net_ffb_kg) || 0,
         parseInt(unripe) || 0, parseInt(underripe) || 0, parseInt(normal_ripe) || 0, parseInt(over_ripe) || 0, parseInt(empty_bunch) || 0, parseInt(long_stalk) || 0, parseInt(rat_damage) || 0, parseInt(total_janjang) || 0]);
        res.json({ success: true, id: result.rows[0]?.id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/ffb_crop_quality/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { date, estate, time_check, sp_no, divisi, blok, no_truck, net_ffb_kg, unripe, underripe, normal_ripe, over_ripe, empty_bunch, long_stalk, rat_damage, total_janjang } = req.body;
        await pool.query(`UPDATE ffb_crop_quality SET
            date = $1, estate = $2, time_check = $3, sp_no = $4, divisi = $5, blok = $6, no_truck = $7, net_ffb_kg = $8,
            unripe = $9, underripe = $10, normal_ripe = $11, over_ripe = $12,
            empty_bunch = $13, long_stalk = $14, rat_damage = $15, total_janjang = $16
            WHERE id = $17`,
        [date, estate, time_check || '', sp_no || '', divisi || '', blok || '', no_truck, parseFloat(net_ffb_kg) || 0,
         parseInt(unripe) || 0, parseInt(underripe) || 0, parseInt(normal_ripe) || 0, parseInt(over_ripe) || 0,
         parseInt(empty_bunch) || 0, parseInt(long_stalk) || 0, parseInt(rat_damage) || 0, parseInt(total_janjang) || 0, id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/ffb_crop_quality/update/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { date, estate, time_check, sp_no, divisi, blok, no_truck, net_ffb_kg, unripe, underripe, normal_ripe, over_ripe, empty_bunch, long_stalk, rat_damage, total_janjang } = req.body;
        await pool.query(`UPDATE ffb_crop_quality SET
            date = $1, estate = $2, time_check = $3, sp_no = $4, divisi = $5, blok = $6, no_truck = $7, net_ffb_kg = $8,
            unripe = $9, underripe = $10, normal_ripe = $11, over_ripe = $12,
            empty_bunch = $13, long_stalk = $14, rat_damage = $15, total_janjang = $16
            WHERE id = $17`,
        [date, estate, time_check || '', sp_no || '', divisi || '', blok || '', no_truck, parseFloat(net_ffb_kg) || 0,
         parseInt(unripe) || 0, parseInt(underripe) || 0, parseInt(normal_ripe) || 0, parseInt(over_ripe) || 0,
         parseInt(empty_bunch) || 0, parseInt(long_stalk) || 0, parseInt(rat_damage) || 0, parseInt(total_janjang) || 0, id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/ffb_crop_quality/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const targetId = parseInt(id) || id;
        const result = await pool.query('DELETE FROM ffb_crop_quality WHERE id = $1', [targetId]);
        res.json({ success: true, rowCount: result?.rowCount || 0 });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/ffb_crop_quality/delete/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const targetId = parseInt(id) || id;
        const result = await pool.query('DELETE FROM ffb_crop_quality WHERE id = $1', [targetId]);
        res.json({ success: true, rowCount: result?.rowCount || 0 });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/ffb_crop_quality/delete_item', async (req, res) => {
    try {
        const { id, date, mill, estate, divisi, blok, no_truck, total_janjang } = req.body;
        let deleted = false;
        if (id) {
            const r = await pool.query('DELETE FROM ffb_crop_quality WHERE id = $1', [parseInt(id) || id]);
            if (r && r.rowCount > 0) deleted = true;
        }
        if (!deleted) {
            try {
                if (process.env.DATABASE_URL) {
                    let q = 'DELETE FROM ffb_crop_quality WHERE ctid IN (SELECT ctid FROM ffb_crop_quality WHERE date = $1 AND estate = $2';
                    let params = [date, estate];
                    if (no_truck) {
                        params.push(no_truck);
                        q += ` AND no_truck = $${params.length}`;
                    }
                    if (total_janjang) {
                        params.push(parseInt(total_janjang) || 0);
                        q += ` AND total_janjang = $${params.length}`;
                    }
                    q += ' LIMIT 1)';
                    await pool.query(q, params);
                } else {
                    let q = 'DELETE FROM ffb_crop_quality WHERE rowid IN (SELECT rowid FROM ffb_crop_quality WHERE date = ? AND estate = ?';
                    let params = [date, estate];
                    if (no_truck) {
                        params.push(no_truck);
                        q += ' AND no_truck = ?';
                    }
                    if (total_janjang) {
                        params.push(parseInt(total_janjang) || 0);
                        q += ' AND total_janjang = ?';
                    }
                    q += ' LIMIT 1)';
                    await pool.query(q, params);
                }
            } catch (errQ) {
                const check = await pool.query('SELECT id FROM ffb_crop_quality WHERE date = $1 AND estate = $2 ORDER BY id DESC LIMIT 1', [date, estate]);
                if (check.rows.length > 0 && check.rows[0].id) {
                    await pool.query('DELETE FROM ffb_crop_quality WHERE id = $1', [check.rows[0].id]);
                }
            }
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/ffb_crop_quality', async (req, res) => {
    if (req.body && !req.body.entries && req.body.estate) {
        // Single row insert fallback
        try {
            const item = req.body;
            const result = await pool.query(`INSERT INTO ffb_crop_quality (
                date, mill, estate, time_check, sp_no, divisi, blok, no_truck, net_ffb_kg,
                unripe, underripe, normal_ripe, over_ripe, empty_bunch, long_stalk, rat_damage, total_janjang
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`, 
            [item.date, item.mill, item.estate, item.time_check || '', item.sp_no || '', item.divisi || '', item.blok || '', item.no_truck, parseFloat(item.net_ffb_kg) || 0,
             parseInt(item.unripe) || 0, parseInt(item.underripe) || 0, parseInt(item.normal_ripe) || 0, parseInt(item.over_ripe) || 0, parseInt(item.empty_bunch) || 0, parseInt(item.long_stalk) || 0, parseInt(item.rat_damage) || 0, parseInt(item.total_janjang) || 0]);
            return res.json({ success: true, id: result.rows[0]?.id });
        } catch (err) {
            return res.status(500).json({ error: err.message });
        }
    }

    const client = await pool.connect();
    try {
        const { date, mill, entries } = req.body;
        
        await client.query('BEGIN');
        await client.query('DELETE FROM ffb_crop_quality WHERE mill=$1 AND date=$2', [mill, date]);
        
        if (Array.isArray(entries)) {
            for (let item of entries) {
                if (item.estate) {
                    await client.query(`INSERT INTO ffb_crop_quality (
                        date, mill, estate, time_check, sp_no, divisi, blok, no_truck, net_ffb_kg,
                        unripe, underripe, normal_ripe, over_ripe, empty_bunch, long_stalk, rat_damage, total_janjang
                    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`, 
                    [date, mill, item.estate, item.time_check || '', item.sp_no || '', item.divisi, item.blok, item.no_truck, parseFloat(item.net_ffb_kg) || 0,
                     item.unripe, item.underripe, item.normal_ripe, item.over_ripe, item.empty_bunch, item.long_stalk, item.rat_damage || 0, item.total_janjang]);
                }
            }
        }
        await client.query('COMMIT');
        res.json({ success: true });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally {
        client.release();
    }
});

// MILL DASHBOARD DATA (Combined for today)
app.get('/api/mill_dashboard/:mill/:date', async (req, res) => {
    try {
        const { mill, date } = req.params;
        const month = date.substring(0, 7);
        
        const ffa_today = await pool.query('SELECT * FROM processing_ffa WHERE mill=$1 AND date=$2 ORDER BY time_hour ASC', [mill, date]);
        const ffa_month = await pool.query("SELECT * FROM processing_ffa WHERE mill=$1 AND date LIKE $2 || '%' ORDER BY date, time_hour ASC", [mill, month]);
        
        const cst_today = await pool.query('SELECT * FROM processing_liquid WHERE mill=$1 AND date=$2 ORDER BY time_hour ASC', [mill, date]);
        const cst_month = await pool.query("SELECT * FROM processing_liquid WHERE mill=$1 AND date LIKE $2 || '%' ORDER BY date, time_hour ASC", [mill, month]);
        
        res.json({
            ffa_today: ffa_today.rows,
            ffa_month: ffa_month.rows,
            cst_today: cst_today.rows,
            cst_month: cst_month.rows
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


// ==========================================
// HACCP DOCUMENT API ENDPOINTS
// ==========================================

// 1. PERSONAL HYGIENE
app.get('/api/haccp/personal-hygiene/range/:mill/:startDate/:endDate', async (req, res) => {
    try {
        const { mill, startDate, endDate } = req.params;
        let query = 'SELECT * FROM haccp_personal_hygiene WHERE date >= $1 AND date <= $2';
        let params = [startDate, endDate];
        if (mill && mill !== 'all' && !mill.toLowerCase().includes('semua')) {
            query += ' AND (LOWER(mill) = LOWER($3) OR mill IS NULL OR mill = \'\')';
            params.push(mill);
        }
        query += ' ORDER BY date DESC, time_in DESC, id DESC';
        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        console.error('Error in GET /api/haccp/personal-hygiene/range:', err);
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/haccp/personal-hygiene/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const result = await pool.query('SELECT * FROM haccp_personal_hygiene WHERE id = $1', [id]);
        if (result.rows.length === 0) return res.status(404).json({ error: 'Data tidak ditemukan' });
        res.json(result.rows[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/haccp/personal-hygiene', async (req, res) => {
    try {
        const {
            mill, date, time_in, name, institution, purpose, target_area,
            q_demam, q_batuk, q_diare, q_luka, q_tifus, q_obat,
            q_hepatitis, q_jaundice, q_kontak_hep,
            is_allowed, notes, officer_name
        } = req.body;

        const result = await pool.query(`
            INSERT INTO haccp_personal_hygiene (
                mill, date, time_in, name, institution, purpose, target_area,
                q_demam, q_batuk, q_diare, q_luka, q_tifus, q_obat,
                q_hepatitis, q_jaundice, q_kontak_hep,
                is_allowed, notes, officer_name
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
            RETURNING *
        `, [
            mill || 'Bunga Tanjung Mill', date, time_in, name, institution, purpose, target_area,
            q_demam || 'tidak', q_batuk || 'tidak', q_diare || 'tidak', q_luka || 'tidak', q_tifus || 'tidak', q_obat || 'tidak',
            q_hepatitis || 'tidak', q_jaundice || 'tidak', q_kontak_hep || 'tidak',
            is_allowed !== undefined ? is_allowed : 1, notes || '', officer_name || ''
        ]);

        const savedRow = (result.rows && result.rows.length > 0) ? result.rows[0] : { id: 1, ...req.body };
        res.json({ success: true, data: savedRow });
    } catch (err) {
        console.error('Error in POST /api/haccp/personal-hygiene:', err);
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/haccp/personal-hygiene/:id', async (req, res) => {
    try {
        const { id } = req.params;
        await pool.query('DELETE FROM haccp_personal_hygiene WHERE id = $1', [id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 2. PEMERIKSAAN TANKI CPO
app.get('/api/haccp/cpo-tank/range/:mill/:startDate/:endDate', async (req, res) => {
    try {
        const { mill, startDate, endDate } = req.params;
        let query = 'SELECT * FROM haccp_cpo_tank WHERE date >= $1 AND date <= $2';
        let params = [startDate, endDate];
        if (mill && mill !== 'all' && !mill.toLowerCase().includes('semua')) {
            query += ' AND (LOWER(mill) = LOWER($3) OR mill IS NULL OR mill = \'\')';
            params.push(mill);
        }
        query += ' ORDER BY date DESC, time_check DESC, id DESC';
        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        console.error('Error in GET /api/haccp/cpo-tank/range:', err);
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/haccp/cpo-tank/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const result = await pool.query('SELECT * FROM haccp_cpo_tank WHERE id = $1', [id]);
        if (result.rows.length === 0) return res.status(404).json({ error: 'Data tidak ditemukan' });
        res.json(result.rows[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/haccp/cpo-tank', async (req, res) => {
    try {
        const {
            mill, date, time_check, vehicle_type, vehicle_no, driver_name,
            checklist_data, status_kelayakan, inspector_name, acknowledged_by, notes
        } = req.body;

        const checklistStr = typeof checklist_data === 'object' ? JSON.stringify(checklist_data) : (checklist_data || '{}');

        const result = await pool.query(`
            INSERT INTO haccp_cpo_tank (
                mill, date, time_check, vehicle_type, vehicle_no, driver_name,
                checklist_data, status_kelayakan, inspector_name, acknowledged_by, notes
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
            RETURNING *
        `, [
            mill || 'Bunga Tanjung Mill', date, time_check, vehicle_type || 'Truck', vehicle_no, driver_name,
            checklistStr, status_kelayakan || 'Layak', inspector_name || 'Security', acknowledged_by || 'OA/MA/MHA/MM', notes || ''
        ]);

        const savedRow = (result.rows && result.rows.length > 0) ? result.rows[0] : { id: 1, ...req.body };
        res.json({ success: true, data: savedRow });
    } catch (err) {
        console.error('Error in POST /api/haccp/cpo-tank:', err);
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/haccp/cpo-tank/:id', async (req, res) => {
    try {
        const { id } = req.params;
        await pool.query('DELETE FROM haccp_cpo_tank WHERE id = $1', [id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});


// ==========================================
// BIOGAS PLANT DAILY REPORT API ENDPOINTS
// ==========================================

async function recalculateBiogasFlowsForDate(mill, date) {
    if (!mill || !date) return;
    const curRes = await pool.query(
        'SELECT * FROM biogas_plant_daily WHERE LOWER(mill) = LOWER($1) AND date = $2 ORDER BY slot_order ASC, id ASC',
        [mill, date]
    );
    const rows = curRes.rows || [];
    if (rows.length === 0) return;

    // Load previous day's readings (slot_order < 13, e.g. 05.00 = slot 12) for 07.00 (slot 1) continuity
    let prevDayRows = [];
    try {
        const dObj = new Date(date + 'T00:00:00Z');
        if (!isNaN(dObj.getTime())) {
            dObj.setUTCDate(dObj.getUTCDate() - 1);
            const prevDate = dObj.toISOString().split('T')[0];
            const prevRes = await pool.query(
                'SELECT * FROM biogas_plant_daily WHERE LOWER(mill) = LOWER($1) AND date = $2 AND slot_order < 13 ORDER BY slot_order ASC, id ASC',
                [mill, prevDate]
            );
            prevDayRows = prevRes.rows || [];
        }
    } catch (e) {}

    const meterPairs = [
        { vol: 'ict_total_vol', flow: 'ict_flow' },
        { vol: 'ir1_total_vol', flow: 'ir1_flow' },
        { vol: 'ir2_total_vol', flow: 'ir2_flow' },
        { vol: 'rr1_total_vol', flow: 'rr1_flow' },
        { vol: 'rr2_total_vol', flow: 'rr2_flow' },
        { vol: 'gas_total_vol', flow: 'gas_flow' }
    ];

    const lastSeen = {};
    meterPairs.forEach(m => { lastSeen[m.vol] = null; });

    prevDayRows.forEach(r => {
        const idx = parseInt(r.slot_order, 10) - 12; // slot 12 (05.00 prev day) -> idx 0; today slot 1 (07.00) -> idx 1 (2h diff)
        meterPairs.forEach(m => {
            if (r[m.vol] !== null && r[m.vol] !== undefined && !isNaN(parseFloat(r[m.vol]))) {
                lastSeen[m.vol] = { vol: parseFloat(r[m.vol]), idx };
            }
        });
    });

    for (const r of rows) {
        const idx = parseInt(r.slot_order, 10);
        const computedFlows = {};
        meterPairs.forEach(m => {
            const raw = r[m.vol];
            if (raw !== null && raw !== undefined && !isNaN(parseFloat(raw))) {
                const curVol = parseFloat(raw);
                const prev = lastSeen[m.vol];
                if (prev && idx > prev.idx) {
                    const hoursDiff = (idx - prev.idx) * 2;
                    const diffVol = curVol - prev.vol;
                    computedFlows[m.flow] = diffVol >= 0 ? Number((diffVol / hoursDiff).toFixed(2)) : null;
                } else {
                    computedFlows[m.flow] = null;
                }
                lastSeen[m.vol] = { vol: curVol, idx };
            } else {
                computedFlows[m.flow] = null;
            }
        });

        await pool.query(
            `UPDATE biogas_plant_daily
             SET ict_flow = $1, ir1_flow = $2, ir2_flow = $3, rr1_flow = $4, rr2_flow = $5, gas_flow = $6
             WHERE id = $7`,
            [
                computedFlows.ict_flow,
                computedFlows.ir1_flow,
                computedFlows.ir2_flow,
                computedFlows.rr1_flow,
                computedFlows.rr2_flow,
                computedFlows.gas_flow,
                r.id
            ]
        );
    }
}

async function recalculateBiogasDateAndNext(mill, date) {
    await recalculateBiogasFlowsForDate(mill, date);
    try {
        const dObj = new Date(date + 'T00:00:00Z');
        if (!isNaN(dObj.getTime())) {
            dObj.setUTCDate(dObj.getUTCDate() + 1);
            const nextDate = dObj.toISOString().split('T')[0];
            await recalculateBiogasFlowsForDate(mill, nextDate);
        }
    } catch (e) {}
}

app.get('/api/biogas-plant/range/:mill/:startDate/:endDate', async (req, res) => {
    try {
        const { mill, startDate, endDate } = req.params;
        const { shift } = req.query;
        let query = 'SELECT * FROM biogas_plant_daily WHERE date >= $1 AND date <= $2';
        const params = [startDate, endDate];
        let pIdx = 3;
        if (mill && mill !== 'all' && !mill.toLowerCase().includes('semua')) {
            query += ` AND LOWER(mill) = LOWER($${pIdx++})`;
            params.push(mill);
        }
        if (shift && shift !== 'all') {
            query += ` AND LOWER(shift) = LOWER($${pIdx++})`;
            params.push(shift);
        }
        query += ' ORDER BY date ASC, slot_order ASC, id ASC';
        const result = await pool.query(query, params);
        res.json(result.rows || []);
    } catch (err) {
        console.error('Error in GET /api/biogas-plant/range:', err);
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/biogas-plant/:mill/:date', async (req, res) => {
    try {
        const { mill, date } = req.params;
        const { shift } = req.query;
        let query = 'SELECT * FROM biogas_plant_daily WHERE date = $1';
        const params = [date];
        let pIdx = 2;
        if (mill && mill !== 'all' && !mill.toLowerCase().includes('semua')) {
            query += ` AND LOWER(mill) = LOWER($${pIdx++})`;
            params.push(mill);
        }
        if (shift && shift !== 'all') {
            query += ` AND LOWER(shift) = LOWER($${pIdx++})`;
            params.push(shift);
        }
        query += ' ORDER BY slot_order ASC, id ASC';
        const result = await pool.query(query, params);
        res.json(result.rows || []);
    } catch (err) {
        console.error('Error in GET /api/biogas-plant/:mill/:date:', err);
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/biogas-plant', async (req, res) => {
    try {
        const body = req.body || {};
        const toNum = (v) => {
            if (v === '' || v === null || v === undefined) return null;
            const n = parseFloat(String(v).replace(',', '.'));
            return isNaN(n) ? null : n;
        };

        const mill = body.mill || 'Dendy Marker Mill';
        const date = body.date;
        const slot_order = parseInt(body.slot_order, 10);
        const time_slot = body.time_slot || '07.00';

        if (!date || isNaN(slot_order)) {
            return res.status(400).json({ error: 'Tanggal dan Jam (slot) wajib diisi.' });
        }

        // --- SAFETY VALIDATION (Server-Side Guardrails) ---
        const allowReset = !!body.allow_meter_reset && String(body.remarks || '').trim().length >= 3;
        const safetyErrors = [];
        const MAX_LIQUID_FLOW = 200;
        const MAX_GAS_FLOW = 2500;

        const meterDefs = [
            { field: 'ict_total_vol', label: 'Inlet Cooling Tower', maxFlow: MAX_LIQUID_FLOW },
            { field: 'ir1_total_vol', label: 'Inlet Reactor 1', maxFlow: MAX_LIQUID_FLOW },
            { field: 'ir2_total_vol', label: 'Inlet Reactor 2', maxFlow: MAX_LIQUID_FLOW },
            { field: 'rr1_total_vol', label: 'Recirculation Reactor 1', maxFlow: MAX_LIQUID_FLOW },
            { field: 'rr2_total_vol', label: 'Recirculation Reactor 2', maxFlow: MAX_LIQUID_FLOW },
            { field: 'gas_total_vol', label: 'Gas Flow Meter Biogas', maxFlow: MAX_GAS_FLOW }
        ];

        const nonNegativeChecks = [
            ['ict_total_vol', 'Total Vol Inlet Cooling Tower'],
            ['ir1_total_vol', 'Total Vol Inlet Reactor 1'],
            ['ir2_total_vol', 'Total Vol Inlet Reactor 2'],
            ['rr1_total_vol', 'Total Vol Recirculation Reactor 1'],
            ['rr2_total_vol', 'Total Vol Recirculation Reactor 2'],
            ['gas_total_vol', 'Total Vol Gas Biogas'],
            ['gas_methane', 'Methane (%)'],
            ['temp_ct_in', 'Temp Cooling Tower In'],
            ['temp_ct_out', 'Temp Cooling Tower Out'],
            ['temp_pome_in', 'Temp Air POME In'],
            ['temp_pome_out', 'Temp Air POME Out'],
            ['press_pump_1', 'Tekanan Pompa Bar (I)'],
            ['press_pump_2', 'Tekanan Pompa Bar (II)'],
            ['flare_pilot', 'Temp Enclosed Flare Pilot'],
            ['flare_temp', 'Temp Enclosed Flare Flare'],
            ['flare_stack', 'Temp Enclosed Flare Stack']
        ];
        nonNegativeChecks.forEach(([k, label]) => {
            const v = toNum(body[k]);
            if (v !== null && v < 0) safetyErrors.push(`${label} tidak boleh bernilai negatif (${v}).`);
        });

        const vMethane = toNum(body.gas_methane);
        if (vMethane !== null && vMethane > 100) safetyErrors.push(`Methane (${vMethane}%) tidak boleh melebihi 100%.`);
        [['temp_ct_in', 'Temp CT In'], ['temp_ct_out', 'Temp CT Out'], ['temp_pome_in', 'Temp POME In'], ['temp_pome_out', 'Temp POME Out']].forEach(([k, lbl]) => {
            const v = toNum(body[k]);
            if (v !== null && v > 120) safetyErrors.push(`${lbl} (${v}°C) melebihi batas wajar 120°C.`);
        });
        [['press_pump_1', 'Tekanan Pompa Bar (I)'], ['press_pump_2', 'Tekanan Pompa Bar (II)']].forEach(([k, lbl]) => {
            const v = toNum(body[k]);
            if (v !== null && v > 15) safetyErrors.push(`${lbl} (${v} Bar) melebihi batas aman 15 Bar.`);
        });
        [['flare_pilot', 'Flare Pilot'], ['flare_temp', 'Flare'], ['flare_stack', 'Flare Stack']].forEach(([k, lbl]) => {
            const v = toNum(body[k]);
            if (v !== null && v > 1500) safetyErrors.push(`Temp ${lbl} (${v}°C) melebihi batas maksimum 1500°C.`);
        });

        // Fetch same-day & previous-day rows to validate Total Vol monotonic order & Flow max limit
        const curDayRes = await pool.query(
            'SELECT * FROM biogas_plant_daily WHERE LOWER(mill) = LOWER($1) AND date = $2 ORDER BY slot_order ASC',
            [mill, date]
        );
        const curDayRows = curDayRes.rows || [];
        let prevDayRows = [];
        try {
            const dObj = new Date(date + 'T00:00:00Z');
            if (!isNaN(dObj.getTime())) {
                dObj.setUTCDate(dObj.getUTCDate() - 1);
                const prevDate = dObj.toISOString().split('T')[0];
                const prevRes = await pool.query(
                    'SELECT * FROM biogas_plant_daily WHERE LOWER(mill) = LOWER($1) AND date = $2 AND slot_order < 13 ORDER BY slot_order ASC',
                    [mill, prevDate]
                );
                prevDayRows = prevRes.rows || [];
            }
        } catch (e) {}

        meterDefs.forEach(m => {
            const curVal = toNum(body[m.field]);
            if (curVal === null) return;

            // Find closest previous reading
            let prev = null;
            curDayRows.filter(r => parseInt(r.slot_order, 10) < slot_order).forEach(r => {
                if (r[m.field] !== null && r[m.field] !== undefined && !isNaN(parseFloat(r[m.field]))) {
                    prev = { vol: parseFloat(r[m.field]), idx: parseInt(r.slot_order, 10), label: r.time_slot };
                }
            });
            if (!prev) {
                prevDayRows.forEach(r => {
                    if (r[m.field] !== null && r[m.field] !== undefined && !isNaN(parseFloat(r[m.field]))) {
                        prev = { vol: parseFloat(r[m.field]), idx: parseInt(r.slot_order, 10) - 12, label: `Kemarin ${r.time_slot}` };
                    }
                });
            }

            if (prev) {
                const hoursDiff = (slot_order - prev.idx) * 2;
                const diffVol = curVal - prev.vol;
                if (diffVol < 0 && !allowReset) {
                    safetyErrors.push(`${m.label}: Total Vol (${curVal}) lebih rendah dari pembacaan sebelumnya (${prev.label}: ${prev.vol} m³).`);
                } else if (diffVol >= 0 && hoursDiff > 0) {
                    const flow = Number((diffVol / hoursDiff).toFixed(2));
                    if (flow > m.maxFlow) {
                        safetyErrors.push(`${m.label}: Flow otomatis ${flow} m³/h melebihi batas maksimum ${m.maxFlow} m³/h.`);
                    }
                }
            }

            // Find closest next reading on same day (if editing an earlier slot)
            const nextRow = curDayRows.find(r => parseInt(r.slot_order, 10) > slot_order && r[m.field] !== null && r[m.field] !== undefined && !isNaN(parseFloat(r[m.field])));
            if (nextRow) {
                const nextVol = parseFloat(nextRow[m.field]);
                const hoursDiffNext = (parseInt(nextRow.slot_order, 10) - slot_order) * 2;
                const diffNext = nextVol - curVal;
                if (diffNext < 0 && !allowReset) {
                    safetyErrors.push(`${m.label}: Total Vol (${curVal}) lebih tinggi dari pembacaan sesudahnya (${nextRow.time_slot}: ${nextVol} m³).`);
                } else if (diffNext >= 0 && hoursDiffNext > 0) {
                    const nextFlow = Number((diffNext / hoursDiffNext).toFixed(2));
                    if (nextFlow > m.maxFlow) {
                        safetyErrors.push(`${m.label}: Mengubah nilai ini membuat Flow jam ${nextRow.time_slot} menjadi ${nextFlow} m³/h (melebihi batas ${m.maxFlow} m³/h).`);
                    }
                }
            }
        });

        if (safetyErrors.length > 0) {
            return res.status(400).json({
                success: false,
                error: 'Validasi Safety Gagal:\n- ' + safetyErrors.join('\n- '),
                safetyErrors
            });
        }

        const params = [
            mill,
            date,
            body.shift || '',
            slot_order,
            time_slot,
            toNum(body.ict_flow),
            toNum(body.ict_total_vol),
            toNum(body.ir1_flow),
            toNum(body.ir1_total_vol),
            toNum(body.ir2_flow),
            toNum(body.ir2_total_vol),
            toNum(body.rr1_flow),
            toNum(body.rr1_total_vol),
            toNum(body.rr2_flow),
            toNum(body.rr2_total_vol),
            toNum(body.gas_flow),
            toNum(body.gas_total_vol),
            toNum(body.gas_methane),
            toNum(body.temp_ct_in),
            toNum(body.temp_ct_out),
            toNum(body.temp_pome_in),
            toNum(body.temp_pome_out),
            toNum(body.press_pump_1),
            toNum(body.press_pump_2),
            toNum(body.flare_pilot),
            toNum(body.flare_temp),
            toNum(body.flare_stack),
            body.remarks || '',
            body.operator_name || '',
            new Date().toISOString()
        ];

        const result = await pool.query(`
            INSERT INTO biogas_plant_daily (
                mill, date, shift, slot_order, time_slot,
                ict_flow, ict_total_vol,
                ir1_flow, ir1_total_vol,
                ir2_flow, ir2_total_vol,
                rr1_flow, rr1_total_vol,
                rr2_flow, rr2_total_vol,
                gas_flow, gas_total_vol, gas_methane,
                temp_ct_in, temp_ct_out,
                temp_pome_in, temp_pome_out,
                press_pump_1, press_pump_2,
                flare_pilot, flare_temp, flare_stack,
                remarks, operator_name, updated_at
            ) VALUES (
                $1,$2,$3,$4,$5,
                $6,$7,
                $8,$9,
                $10,$11,
                $12,$13,
                $14,$15,
                $16,$17,$18,
                $19,$20,
                $21,$22,
                $23,$24,
                $25,$26,$27,
                $28,$29,$30
            )
            ON CONFLICT (mill, date, slot_order) DO UPDATE SET
                shift = EXCLUDED.shift,
                time_slot = EXCLUDED.time_slot,
                ict_flow = EXCLUDED.ict_flow,
                ict_total_vol = EXCLUDED.ict_total_vol,
                ir1_flow = EXCLUDED.ir1_flow,
                ir1_total_vol = EXCLUDED.ir1_total_vol,
                ir2_flow = EXCLUDED.ir2_flow,
                ir2_total_vol = EXCLUDED.ir2_total_vol,
                rr1_flow = EXCLUDED.rr1_flow,
                rr1_total_vol = EXCLUDED.rr1_total_vol,
                rr2_flow = EXCLUDED.rr2_flow,
                rr2_total_vol = EXCLUDED.rr2_total_vol,
                gas_flow = EXCLUDED.gas_flow,
                gas_total_vol = EXCLUDED.gas_total_vol,
                gas_methane = EXCLUDED.gas_methane,
                temp_ct_in = EXCLUDED.temp_ct_in,
                temp_ct_out = EXCLUDED.temp_ct_out,
                temp_pome_in = EXCLUDED.temp_pome_in,
                temp_pome_out = EXCLUDED.temp_pome_out,
                press_pump_1 = EXCLUDED.press_pump_1,
                press_pump_2 = EXCLUDED.press_pump_2,
                flare_pilot = EXCLUDED.flare_pilot,
                flare_temp = EXCLUDED.flare_temp,
                flare_stack = EXCLUDED.flare_stack,
                remarks = EXCLUDED.remarks,
                operator_name = EXCLUDED.operator_name,
                updated_at = EXCLUDED.updated_at
            RETURNING *
        `, params);

        // Auto-recalculate hourly Flow (m3/h) from Total Vol differences for this date & next day
        await recalculateBiogasDateAndNext(mill, date);

        const refreshed = await pool.query(
            'SELECT * FROM biogas_plant_daily WHERE LOWER(mill) = LOWER($1) AND date = $2 AND slot_order = $3',
            [mill, date, slot_order]
        );
        const savedRow = (refreshed.rows && refreshed.rows.length > 0)
            ? refreshed.rows[0]
            : ((result.rows && result.rows.length > 0) ? result.rows[0] : body);
        res.json({ success: true, data: savedRow });
    } catch (err) {
        console.error('Error in POST /api/biogas-plant:', err);
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/biogas-plant/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const existing = await pool.query('SELECT mill, date FROM biogas_plant_daily WHERE id = $1', [id]);
        await pool.query('DELETE FROM biogas_plant_daily WHERE id = $1', [id]);
        if (existing.rows && existing.rows.length > 0) {
            await recalculateBiogasDateAndNext(existing.rows[0].mill, existing.rows[0].date);
        }
        res.json({ success: true });
    } catch (err) {
        console.error('Error in DELETE /api/biogas-plant/:id:', err);
        res.status(500).json({ error: err.message });
    }
});


// Start Server
app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});



