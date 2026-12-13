package com.chandyhack.chandydocument

import android.app.Application

/** Both windows (full app and assistant) run in this one process, so they share the WebView's storage. */
class ChandyApp : Application()
