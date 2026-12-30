package io.tivi.androidtv;

import java.io.InputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

/** Ce que le serveur de la télé refuse, essayé sur cet ordinateur : android/test/essai.sh. */
public final class Attaques {
    /** Jamais ceux d'une vraie passerelle, peut-être ouverte sur cet ordinateur. */
    private static final int[] ESSAI = {47801, 47802};
    private static int bad;

    private static void ok(boolean good, String what) {
        System.out.println((good ? "ok    " : "ÉCHEC ") + what);
        bad += good ? 0 : 1;
    }

    private static String raw(String text, int ms) throws Exception {
        try (Socket s = new Socket("127.0.0.1", port)) {
            s.setSoTimeout(ms);
            s.getOutputStream().write(text.getBytes(StandardCharsets.UTF_8));
            return all(s);
        } catch (java.io.IOException gone) {
            return "";
        }
    }

    private static String all(Socket s) throws Exception {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        InputStream in = s.getInputStream();
        byte[] block = new byte[4096];
        try {
            for (int n; (n = in.read(block)) > 0; ) {
                out.write(block, 0, n);
            }
        } catch (java.io.IOException gone) {
            // Coupé par le serveur.
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    private static int status(String reply) {
        return reply.startsWith("HTTP/1.1 ") ? Integer.parseInt(reply.substring(9, 12)) : 0;
    }

    private static int port;

    private static String post(String path, String host, String origin, String more, String body) {
        return "POST " + path + " HTTP/1.1\r\nHost: " + host + "\r\n" + (origin == null ? "" : "Origin: " + origin + "\r\n")
            + more + "Content-Length: " + body.getBytes(StandardCharsets.UTF_8).length + "\r\n\r\n" + body;
    }

    public static void main(String[] args) throws Exception {
        AtomicInteger heard = new AtomicInteger();
        Serveur[] it = new Serveur[1];
        String[] last = new String[1];
        it[0] = new Serveur((Inet4Address) InetAddress.getByName("127.0.0.1"), 8, ESSAI,
            "<p>page é</p>".getBytes(StandardCharsets.UTF_8), (id, path, body) -> {
                heard.incrementAndGet();
                last[0] = body;
                if (!body.contains("muet")) {
                    it[0].answer(id, 200, "{\"dit\":\"é\"}");
                }
            });
        String here = it[0].host();
        port = Integer.parseInt(here.substring(here.indexOf(':') + 1));
        String site = "http://" + here;
        String json = "Content-Type: application/json\r\n";

        String page = raw("GET / HTTP/1.1\r\nHost: " + here + "\r\n\r\n", 3000);
        ok(status(page) == 200 && page.endsWith("<p>page é</p>") && page.contains("frame-ancestors 'none'"), "la page, avec ses protections");
        String good = raw(post("/api", here, site, json, "{\"a\":\"é\"}"), 3000);
        ok(status(good) == 200 && good.endsWith("{\"dit\":\"é\"}") && last[0].equals("{\"a\":\"é\"}"), "une demande de la page");
        int before = heard.get();
        Object[][] refused = {
            {"nom d'un autre site (DNS rebinding)", 403, post("/api", "piege.test:" + port, "http://piege.test:" + port, json, "{}")},
            {"nom d'un autre site, lecture de la page", 403, "GET / HTTP/1.1\r\nHost: piege.test:" + port + "\r\n\r\n"},
            {"sans hôte", 403, "GET / HTTP/1.1\r\n\r\n"},
            {"adresse sans le port", 403, "GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n"},
            {"page d'un autre site", 403, post("/api", here, "http://piege.test", json, "{}")},
            {"origine cachée", 403, post("/api", here, "null", json, "{}")},
            {"sans origine", 403, post("/api", here, null, json, "{}")},
            {"origine à demi vraie", 403, post("/api", here, site + ".piege.test", json, "{}")},
            {"autre site, dit par le navigateur", 403, post("/api", here, site, json + "Sec-Fetch-Site: cross-site\r\n", "{}")},
            {"formulaire", 403, post("/api", here, site, "Content-Type: text/plain\r\n", "{}")},
            {"adresse inconnue", 404, post("/api/state", here, site, json, "{}")},
            {"fichier", 404, "GET /../../data HTTP/1.1\r\nHost: " + here + "\r\n\r\n"},
            {"autre méthode", 405, "OPTIONS / HTTP/1.1\r\nHost: " + here + "\r\n\r\n"},
            {"deux hôtes", 400, "GET / HTTP/1.1\r\nHost: " + here + "\r\nHost: piege.test\r\n\r\n"},
            {"deux longueurs", 400, post("/api", here, site, json + "Content-Length: 5\r\n", "{}")},
            {"longueur négative", 400, "POST /api HTTP/1.1\r\nHost: " + here + "\r\nContent-Length: -1\r\n\r\n"},
            {"morceaux", 400, "POST /api HTTP/1.1\r\nHost: " + here + "\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n"},
            {"demande trop grande", 413, "POST /api HTTP/1.1\r\nHost: " + here + "\r\nContent-Length: 3000000\r\n\r\n"},
            {"en-tête trop grand", 413, "GET / HTTP/1.1\r\nX: " + new String(new char[20000]).replace('\0', 'a') + "\r\n\r\n"},
            {"pas du HTTP", 400, "bonjour\r\n\r\n"},
        };
        for (Object[] one : refused) {
            int got = status(raw((String) one[2], 3000));
            ok(got == (Integer) one[1], "refusé, " + one[0] + " : " + got);
        }
        ok(heard.get() == before, "l'app n'a rien lu de tout cela");

        InetAddress tv = InetAddress.getByName("192.168.4.58");
        ok(Serveur.sameNetwork(InetAddress.getByName("192.168.7.9"), tv, 22) && !Serveur.sameNetwork(InetAddress.getByName("192.168.8.9"), tv, 22)
            && !Serveur.sameNetwork(InetAddress.getByName("8.8.8.8"), tv, 22) && !Serveur.sameNetwork(InetAddress.getByName("192.168.4.9"), tv, 0)
            && !Serveur.sameNetwork(InetAddress.getByName("::1"), tv, 22), "seulement le réseau de la maison");

        List<Socket> slow = new ArrayList<>();
        long t0 = System.nanoTime();
        for (int i = 0; i < 40; i++) {
            Socket s = new Socket("127.0.0.1", port);
            s.getOutputStream().write("GET / HT".getBytes(StandardCharsets.UTF_8));
            slow.add(s);
        }
        Thread.sleep(300);
        ok(status(raw("GET / HTTP/1.1\r\nHost: " + here + "\r\n\r\n", 2000)) == 0, "un appareil n'a que huit places");
        Thread.sleep(5600);
        ok(status(raw("GET / HTTP/1.1\r\nHost: " + here + "\r\n\r\n", 2000)) == 200,
            "places lentes reprises en " + (System.nanoTime() - t0) / 1_000_000_000 + " s");
        for (Socket s : slow) {
            s.close();
        }

        Thread quiet = new Thread(() -> {
            try {
                last[0] = "réponse " + status(raw(post("/api", here, site, json, "muet"), 20000));
            } catch (Exception never) {
                last[0] = "erreur";
            }
        });
        quiet.start();
        Thread.sleep(500);
        it[0].close();
        quiet.join(3000);
        ok(!quiet.isAlive(), "fermé : personne n'attend, " + last[0]);
        ok(raw("GET / HTTP/1.1\r\nHost: " + here + "\r\n\r\n", 1000).isEmpty(), "fermé : plus rien ne répond");
        Serveur again = new Serveur((Inet4Address) InetAddress.getByName("127.0.0.1"), 8, ESSAI, new byte[0], (id, path, body) -> { });
        ok(again.host().equals(here), "rouvert à la même adresse");
        again.close();
        System.out.println(bad == 0 ? "Tout est bon" : bad + " échec(s)");
        System.exit(bad);
    }
}
