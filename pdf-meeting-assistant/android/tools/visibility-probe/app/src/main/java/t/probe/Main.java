package t.probe;
import android.app.Activity; import android.content.Intent; import android.content.pm.ResolveInfo;
import android.os.Bundle; import android.util.Log; import android.widget.TextView; import java.util.List; import android.view.ActionMode; import android.view.Menu; import android.view.MenuItem;
public class Main extends Activity {
  @Override protected void onCreate(Bundle b) { super.onCreate(b);
    TextView t = new TextView(this); t.setTextIsSelectable(true); t.setId(0x7f0a0001); t.setTextSize(28); t.setPadding(40,200,40,40);
    t.setText("Probe text to select for the menu test"); setContentView(t);
    t.setCustomSelectionActionModeCallback(new ActionMode.Callback() {
      public boolean onCreateActionMode(ActionMode m, Menu menu) { return true; }
      public boolean onPrepareActionMode(ActionMode m, Menu menu) {
        StringBuilder z = new StringBuilder("MENU items=" + menu.size());
        for (int k = 0; k < menu.size(); k++) z.append(" | ").append(menu.getItem(k).getTitle());
        Log.i("PROBE", getPackageName() + " " + z); return true; }
      public boolean onActionItemClicked(ActionMode m, MenuItem it) { return false; }
      public void onDestroyActionMode(ActionMode m) {} });
    // Exactly what TextView's selection menu asks the package manager for
    Intent i = new Intent(Intent.ACTION_PROCESS_TEXT).setType("text/plain");
    List<ResolveInfo> r = getPackageManager().queryIntentActivities(i, 0);
    StringBuilder s = new StringBuilder("PROBE count=" + r.size());
    for (ResolveInfo x : r) s.append(" | ").append(x.activityInfo.packageName).append('/').append(x.activityInfo.name).append(" label=").append(x.loadLabel(getPackageManager()));
    Log.i("PROBE", getPackageName() + " " + s);
    // optional: share text to the system chooser (tests whether sharing creates visibility afterwards)
    if (getIntent().getBooleanExtra("share", false)) startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "Synthetic probe text"), "Share"));
  }
}
