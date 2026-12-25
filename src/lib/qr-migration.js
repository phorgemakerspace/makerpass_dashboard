// SQLite cannot drop an inline UNIQUE column. Rebuild those two tables inside
// one transaction, keeping unrelated columns, indexes, triggers and high-water IDs.
function removeUniqueColumn(db, table, column) {
	const fields = db.pragma('table_info('+table+')').map(c => c.name);
	if (!fields.includes(column)) return;
	const schema = db.prepare("SELECT sql FROM sqlite_schema WHERE name=? AND type='table'").get(table).sql;
	const definition = schema.slice(schema.indexOf('(')).replace(
		new RegExp(',\\s*["`]?'+column+'["`]?\\s+[^,)]*(?=[,)])','i'), '');
	if (definition.includes(column)) throw new Error('Unexpected legacy schema for '+table);
	const objects = db.prepare("SELECT sql FROM sqlite_schema WHERE tbl_name=? AND type IN ('index','trigger') AND sql IS NOT NULL").all(table);
	const high = db.prepare("SELECT 1 FROM sqlite_schema WHERE name='sqlite_sequence'").get()
		&& db.prepare('SELECT seq FROM sqlite_sequence WHERE name=?').get(table);
	const keep = fields.filter(name => name !== column).map(name => '"'+name.replaceAll('"','""')+'"').join(',');
	db.exec(`CREATE TABLE replacement_${table} ${definition};
		INSERT INTO replacement_${table} (${keep}) SELECT ${keep} FROM ${table};
		DROP TABLE ${table};
		ALTER TABLE replacement_${table} RENAME TO ${table};`);
	for (const {sql} of objects) db.exec(sql);
	if (high) db.prepare('UPDATE sqlite_sequence SET seq=max(seq,?) WHERE name=?').run(high.seq,table);
}

export function migrateControllers(db) {
	const has = (table,column) => db.pragma('table_info('+table+')').some(c => c.name === column);
	if (!has('users','rfid') && !has('admin','api_key') && !has('access_logs','rfid')
		&& !has('resources','require_card_present') && !has('resources','card_present_required')) return;
	db.pragma('foreign_keys=OFF');
	db.pragma('legacy_alter_table=ON');
	try {
		db.transaction(() => {
			db.exec('DROP INDEX IF EXISTS idx_users_rfid; DROP INDEX IF EXISTS idx_users_card');
			removeUniqueColumn(db,'users','rfid');
			removeUniqueColumn(db,'admin','api_key');
			if (has('access_logs','rfid')) db.exec('ALTER TABLE access_logs DROP COLUMN rfid');
			if (has('resources','require_card_present') || has('resources','card_present_required')) {
				// The old qr_access CHECK references the retiring column. Pairings
				// remain in qr_controllers and printed labels retain manual_usage.
				db.exec('DROP TRIGGER IF EXISTS unpair_qr');
				if (has('resources','qr_access')) db.exec('ALTER TABLE resources DROP COLUMN qr_access');
				for (const col of ['require_card_present','card_present_required']) {
					if (has('resources',col)) db.exec('ALTER TABLE resources DROP COLUMN '+col);
				}
			}
			if (db.pragma('foreign_key_check').length) throw new Error('Cannot migrate with broken foreign keys');
		}).immediate();
	} finally {
		db.pragma('legacy_alter_table=OFF');
		db.pragma('foreign_keys=ON');
	}
}
