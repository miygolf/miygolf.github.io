package com.nusagolf.ngshot

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.util.Log
import org.json.JSONArray

/** Rounds, courses, the sign-in and what waits to be sent: rows of table, key, json. Only this app can read them. */
class Store(context: Context) : SQLiteOpenHelper(context, "ngshot.db", null, 1) {
    override fun onCreate(db: SQLiteDatabase) = db.execSQL("create table kv (t text not null, k text not null, v text not null, primary key (t, k)) without rowid")
    override fun onUpgrade(db: SQLiteDatabase, old: Int, new: Int) = Unit

    fun all(): JSONArray {
        val keys = readableDatabase.rawQuery("select t, k from kv", null).use { c -> buildList { while (c.moveToNext()) add(arrayOf(c.getString(0), c.getString(1))) } }
        val out = JSONArray()
        // One by one: Android refuses to read a row over 2 MB, and that one must not take the others with it.
        for (key in keys) try {
            readableDatabase.rawQuery("select v from kv where t = ? and k = ?", key).use { c -> if (c.moveToFirst()) out.put(JSONArray().put(key[0]).put(key[1]).put(c.getString(0))) }
        } catch (e: Exception) {
            Log.e("NGShot", "row ${key[0]}", e)
        }
        return out
    }

    /** All of these changes or none. */
    fun save(rows: JSONArray) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            for (i in 0 until rows.length()) {
                val r = rows.getJSONArray(i)
                if (r.isNull(2)) db.execSQL("delete from kv where t = ? and k = ?", arrayOf(r.getString(0), r.getString(1)))
                else db.execSQL("insert or replace into kv (t, k, v) values (?, ?, ?)", arrayOf(r.getString(0), r.getString(1), r.getString(2)))
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }
}
