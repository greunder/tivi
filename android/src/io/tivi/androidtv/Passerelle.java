package io.tivi.androidtv;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.Inet4Address;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Ouvre la page de la télé tant que Tivi est à l'écran, à l'adresse du moment sur le réseau de la maison.
 * Rien ne tourne quand Tivi est fermé.
 */
final class Passerelle {
    interface Page {
        void tell(String event);
    }

    private final ConnectivityManager networks;
    private final byte[] html;
    private final Page page;
    private final HandlerThread thread = new HandlerThread("tivi-reseau");
    private final Handler work;
    private volatile Serveur server;
    private boolean wanted;
    private boolean visible;
    private String told;

    private final ConnectivityManager.NetworkCallback changes = new ConnectivityManager.NetworkCallback() {
        @Override
        public void onLinkPropertiesChanged(Network network, LinkProperties links) {
            work.post(() -> settle(false));
        }

        @Override
        public void onLost(Network network) {
            work.post(() -> settle(false));
        }
    };

    Passerelle(Context context, Page page) throws IOException {
        this.page = page;
        networks = context.getSystemService(ConnectivityManager.class);
        try (InputStream in = context.getAssets().open("passerelle.html")) {
            ByteArrayOutputStream all = new ByteArrayOutputStream();
            byte[] block = new byte[16384];
            for (int n; (n = in.read(block)) > 0; ) {
                all.write(block, 0, n);
            }
            html = all.toByteArray();
        }
        thread.start();
        work = new Handler(thread.getLooper());
        // Sans la condition d'accès à internet : la maison suffit.
        networks.registerNetworkCallback(new NetworkRequest.Builder()
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), changes, work);
    }

    /** Demandé par l'interface ; rechargée, elle redemande et doit réentendre l'adresse. */
    void want(boolean on) {
        work.post(() -> {
            wanted = on;
            settle(true);
        });
    }

    void visible(boolean now) {
        work.post(() -> {
            visible = now;
            settle(false);
        });
    }

    void answer(long id, int status, String body) {
        Serveur now = server;
        if (now != null) {
            now.answer(id, status, body);
        }
    }

    void end() {
        networks.unregisterNetworkCallback(changes);
        work.post(() -> {
            shut();
            thread.quitSafely();
        });
    }

    private void shut() {
        if (server != null) {
            server.close();
            server = null;
        }
    }

    /** Le Wi-Fi ou le câble de la maison, jamais un VPN ni un réseau mobile. */
    private LinkAddress home() {
        for (Network network : networks.getAllNetworks()) {
            NetworkCapabilities can = networks.getNetworkCapabilities(network);
            LinkProperties links = networks.getLinkProperties(network);
            if (can == null || links == null || can.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
                || !can.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                    && !can.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) {
                continue;
            }
            for (LinkAddress one : links.getLinkAddresses()) {
                if (one.getAddress() instanceof Inet4Address && one.getAddress().isSiteLocalAddress()) {
                    return one;
                }
            }
        }
        return null;
    }

    private void settle(boolean again) {
        if (!wanted || !visible) {
            shut();
            told = null;
            return;
        }
        LinkAddress home = home();
        if (server != null && (home == null || !server.address().equals(home.getAddress()))) {
            shut();
        }
        String event = "{\"event\":\"open\",\"address\":\"\"}";
        if (home != null) {
            try {
                if (server == null) {
                    server = new Serveur((Inet4Address) home.getAddress(), home.getPrefixLength(), Serveur.PORTS, html,
                        this::ask);
                }
                event = "{\"event\":\"open\",\"address\":\"" + server.host() + "\"}";
            } catch (IOException refused) {
                Log.w("Tivi", "Passerelle : aucun port libre");
                event = "{\"event\":\"failed\"}";
            }
        }
        if (again || !event.equals(told)) {
            told = event;
            page.tell(event);
        }
    }

    private void ask(long id, String path, String body) {
        try {
            page.tell(new JSONObject().put("event", "ask").put("id", id).put("path", path).put("body", body).toString());
        } catch (JSONException never) {
            answer(id, 400, "{}");
        }
    }
}
