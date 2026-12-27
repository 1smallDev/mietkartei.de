package de.mietkartei.client;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.net.URI;
import java.net.URISyntaxException;

public final class MainActivity extends Activity {
    private static final String DEFAULT_SERVER = "https://app.mietkartei.de";
    private static final String DEMO = "https://demo.mietkartei.de";
    private static final String SERVER_KEY = "server";
    private static final String EDITING_KEY = "editing";
    private static final String DRAFT_KEY = "draft";
    private SharedPreferences preferences;
    private TextView serverLabel;
    private EditText serverInput;

    @Override
    public void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        preferences = getSharedPreferences("connection", MODE_PRIVATE);

        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(getColor(R.color.surface));
        scroll.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        FrameLayout frame = new FrameLayout(this);
        scroll.addView(frame);
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setPadding(dp(24), dp(28), dp(24), dp(28));
        FrameLayout.LayoutParams contentLayout = new FrameLayout.LayoutParams(
                Math.min(getResources().getDisplayMetrics().widthPixels, dp(520)),
                ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        frame.addView(content, contentLayout);

        ImageView icon = new ImageView(this);
        icon.setImageResource(R.drawable.ic_app);
        content.addView(icon, dp(56), dp(56));
        TextView heading = text(34, R.color.heading);
        heading.setText(R.string.app_name);
        heading.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        heading.setAccessibilityHeading(true);
        addRow(content, heading, 12);
        TextView intro = text(17, R.color.body);
        intro.setText(R.string.intro);
        addRow(content, intro, 8);

        Button open = button(R.string.open_service, true);
        open.setOnClickListener(view -> openSite(server()));
        addRow(content, open, 28);
        serverLabel = text(14, R.color.body);
        serverLabel.setText(server());
        addRow(content, serverLabel, 4);
        Button demo = button(R.string.demo, false);
        demo.setOnClickListener(view -> openSite(DEMO));
        addRow(content, demo, 16);
        Button settings = button(R.string.settings, false);
        settings.setOnClickListener(view -> editServer(server()));
        addRow(content, settings, 0);
        setContentView(scroll);

        if (savedState != null && savedState.getBoolean(EDITING_KEY)) {
            editServer(savedState.getString(DRAFT_KEY, server()));
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (serverInput != null) {
            state.putBoolean(EDITING_KEY, true);
            state.putString(DRAFT_KEY, serverInput.getText().toString());
        }
    }

    private String server() {
        return preferences.getString(SERVER_KEY, DEFAULT_SERVER);
    }

    private void editServer(String address) {
        EditText input = new EditText(this);
        serverInput = input;
        input.setSingleLine();
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setHint(R.string.server_address);
        input.setContentDescription(getString(R.string.server_address));
        input.setText(address);
        input.setSelection(input.length());
        FrameLayout field = new FrameLayout(this);
        field.setPadding(dp(24), 0, dp(24), 0);
        field.addView(input, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);

        AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle(R.string.settings)
                .setView(field)
                .setNegativeButton(android.R.string.cancel, null)
                .setNeutralButton(R.string.reset, (ignored, which) -> setServer(DEFAULT_SERVER))
                .setPositiveButton(R.string.save, null)
                .create();
        dialog.setOnDismissListener(ignored -> serverInput = null);
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            String validated = validateServer(input.getText().toString());
            if (validated == null) {
                input.setError(getString(R.string.invalid_address));
                return;
            }
            setServer(validated);
            dialog.dismiss();
        });
    }

    private void setServer(String address) {
        preferences.edit().putString(SERVER_KEY, address).apply();
        serverLabel.setText(address);
    }

    static String validateServer(String address) {
        try {
            URI uri = new URI(address.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                    || uri.getRawUserInfo() != null || uri.getRawAuthority().endsWith(":")
                    || uri.getRawQuery() != null
                    || uri.getRawFragment() != null || uri.getPort() > 65535
                    || uri.getPort() == 0) {
                return null;
            }
            return "https" + uri.toASCIIString().substring(uri.getScheme().length());
        } catch (URISyntaxException exception) {
            return null;
        }
    }

    private void openSite(String address) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(address));
        intent.addCategory(Intent.CATEGORY_BROWSABLE);
        // Supported browsers open a Custom Tab. Other browsers can handle the same HTTPS intent.
        Bundle extras = new Bundle();
        extras.putBinder("android.support.customtabs.extra.SESSION", null);
        intent.putExtras(extras);
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException exception) {
            Toast.makeText(this, R.string.no_browser, Toast.LENGTH_LONG).show();
        }
    }

    private TextView text(int size, int color) {
        TextView view = new TextView(this);
        view.setTextSize(size);
        view.setTextColor(getColor(color));
        return view;
    }

    private Button button(int label, boolean primary) {
        Button button = new Button(this, null, primary
                ? android.R.attr.buttonStyle : android.R.attr.borderlessButtonStyle);
        button.setText(label);
        button.setTextSize(16);
        button.setAllCaps(false);
        button.setMinHeight(dp(52));
        button.setTextColor(getColor(primary ? R.color.on_action : R.color.action));
        if (primary) {
            button.setBackgroundTintList(ColorStateList.valueOf(getColor(R.color.action)));
        }
        return button;
    }

    private void addRow(LinearLayout parent, View child, int topMargin) {
        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        layout.topMargin = dp(topMargin);
        parent.addView(child, layout);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
