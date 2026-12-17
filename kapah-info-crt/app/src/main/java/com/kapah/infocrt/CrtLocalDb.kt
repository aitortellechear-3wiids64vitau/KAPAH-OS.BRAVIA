package com.kapah.infocrt

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

data class CrtItem(
    val id: Long,
    val kind: String, // task | goal | event | reminder | activity | info
    val title: String,
    val meta: String,
    val done: Boolean,
)

class CrtLocalDb(context: Context) : SQLiteOpenHelper(context, "kapah_info_crt.db", null, 1) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS crt_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                kind TEXT NOT NULL,
                title TEXT NOT NULL,
                meta TEXT NOT NULL DEFAULT '',
                done INTEGER NOT NULL DEFAULT 0
            )
            """.trimIndent()
        )
        seedDefaults(db)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {}

    private fun seedDefaults(db: SQLiteDatabase) {
        insertSeed(db, "task", "Revisar agenda y prioridades del día", "Local", 0)
        insertSeed(db, "goal", "Mantener foco de estudio 90 min", "Objetivo diario", 0)
        insertSeed(db, "event", "Bloque de enfoque personal", "10:00", 0)
        insertSeed(db, "reminder", "Hidratación y descanso visual cada hora", "Recordatorio", 0)
        insertSeed(db, "activity", "Revisión nocturna de tareas completadas", "20:30", 0)
        insertSeed(db, "info", "DIGI Android TV en modo ambiental autónomo (sin cuenta)", "Sistema", 0)
    }

    private fun insertSeed(db: SQLiteDatabase, kind: String, title: String, meta: String, done: Int) {
        val cv = ContentValues().apply {
            put("kind", kind)
            put("title", title)
            put("meta", meta)
            put("done", done)
        }
        db.insert("crt_items", null, cv)
    }

    fun listByKind(kind: String): List<CrtItem> {
        val out = mutableListOf<CrtItem>()
        readableDatabase.rawQuery(
            "SELECT id, kind, title, meta, done FROM crt_items WHERE kind = ? ORDER BY done ASC, id DESC",
            arrayOf(kind)
        ).use { cur ->
            while (cur.moveToNext()) {
                out.add(
                    CrtItem(
                        id = cur.getLong(0),
                        kind = cur.getString(1),
                        title = cur.getString(2),
                        meta = cur.getString(3),
                        done = cur.getInt(4) == 1,
                    )
                )
            }
        }
        return out
    }

    fun addItem(kind: String, title: String, meta: String = "Local") {
        val cv = ContentValues().apply {
            put("kind", kind)
            put("title", title.trim())
            put("meta", meta)
            put("done", 0)
        }
        writableDatabase.insert("crt_items", null, cv)
    }

    fun toggleDone(id: Long, currentDone: Boolean) {
        val cv = ContentValues().apply { put("done", if (currentDone) 0 else 1) }
        writableDatabase.update("crt_items", cv, "id = ?", arrayOf(id.toString()))
    }

    fun deleteItem(id: Long) {
        writableDatabase.delete("crt_items", "id = ?", arrayOf(id.toString()))
    }

    fun replaceSyncedItems(kind: String, items: List<Pair<String, String>>) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.delete("crt_items", "kind = ? AND meta LIKE 'KAPAH Sync%'", arrayOf(kind))
            items.forEach { (title, meta) ->
                val cv = ContentValues().apply {
                    put("kind", kind)
                    put("title", title)
                    put("meta", "KAPAH Sync · $meta")
                    put("done", 0)
                }
                db.insert("crt_items", null, cv)
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }
}
