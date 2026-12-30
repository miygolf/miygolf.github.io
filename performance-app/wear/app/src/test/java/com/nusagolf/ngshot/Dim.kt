package com.nusagolf.ngshot

import androidx.activity.compose.setContent
import org.json.JSONObject

/** The dimmed screen as the watch shows it with the arm down. */
fun MainActivity.setContentForTest(state: JSONObject) = setContent { Dial(state, 1) { _, _ -> } }
