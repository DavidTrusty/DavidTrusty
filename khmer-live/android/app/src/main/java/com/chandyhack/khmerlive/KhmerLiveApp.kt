package com.chandyhack.khmerlive

import android.app.Application
import com.chandyhack.khmerlive.web.FileOps

/** Process-wide set-up: notification channels, removal of old shared copies. */
class KhmerLiveApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Notifications.channels(this)
        Thread { FileOps.cleanOutgoing(this) }.start()
    }
}
