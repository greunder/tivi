package io.tivi.androidtv;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

/**
 * La page que la télé sert à la maison. Il n'écoute que sur l'adresse de la télé, n'accepte que son propre réseau,
 * et ne transmet à l'app que des demandes venues de cette page. Le code et le chiffrement sont l'affaire de l'app.
 */
final class Serveur {
    interface App {
        /** La réponse arrive ensuite par {@link #answer}. */
        void ask(long id, String path, String body);
    }

    static final int[] PORTS = {4780, 4781, 4782, 4783, 4784};
    private static final int MAX_HEAD = 16 * 1024;
    private static final int MAX_BODY = 2 * 1024 * 1024;
    private static final int MAX_CLIENTS = 16;
    private static final int MAX_EACH = 8;
    private static final int READ_MS = 5_000;
    /** Un fournisseur peut mettre ce temps à envoyer ses listes. */
    private static final int ANSWER_MS = 45_000;
    private static final int WRITE_MS = 30_000;
    private static final String CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
        + "connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

    private static final class Waiting {
        final CountDownLatch ready = new CountDownLatch(1);
        volatile int status = 503;
        volatile String body = "{}";
    }

    private static final class Refused extends Exception {
        final int status;

        Refused(int status) {
            this.status = status;
        }
    }

    private final Inet4Address here;
    private final int prefix;
    private final byte[] page;
    private final App app;
    private final ServerSocket listening;
    private final Map<Long, Waiting> waiting = new ConcurrentHashMap<>();
    /** Chaque client ouvert, et jusqu'à quand. */
    private final Map<Socket, Long> open = new ConcurrentHashMap<>();
    /** Un ancien serveur ne répond jamais à une demande du suivant. */
    private static final AtomicLong next = new AtomicLong(1);
    private volatile boolean closed;

    Serveur(Inet4Address here, int prefix, int[] ports, byte[] page, App app) throws IOException {
        this.here = here;
        this.prefix = prefix;
        this.page = page;
        this.app = app;
        ServerSocket found = null;
        IOException last = new IOException();
        for (int port : ports) {
            ServerSocket socket = new ServerSocket();
            try {
                socket.setReuseAddress(true);
                socket.bind(new InetSocketAddress(here, port), 16);
                found = socket;
                break;
            } catch (IOException taken) {
                socket.close();
                last = taken;
            }
        }
        if (found == null) {
            throw last;
        }
        listening = found;
        start("tivi-passerelle", this::accept);
        start("tivi-passerelle-garde", this::guard);
    }

    private static void start(String name, Runnable work) {
        Thread thread = new Thread(work, name);
        thread.setDaemon(true);
        thread.start();
    }

    Inet4Address address() {
        return here;
    }

    String host() {
        return here.getHostAddress() + ":" + listening.getLocalPort();
    }

    void close() {
        closed = true;
        shut(listening);
        for (Socket client : open.keySet()) {
            shut(client);
        }
        for (Waiting one : waiting.values()) {
            one.ready.countDown();
        }
    }

    private static void shut(java.io.Closeable socket) {
        try {
            socket.close();
        } catch (IOException ignored) {
            // Déjà fermé.
        }
    }

    void answer(long id, int status, String body) {
        Waiting one = waiting.get(id);
        if (one != null) {
            one.status = status;
            one.body = body;
            one.ready.countDown();
        }
    }

    /** Le même réseau que la télé : rien d'internet, même par une redirection de port. */
    static boolean sameNetwork(InetAddress a, InetAddress b, int prefix) {
        if (!(a instanceof Inet4Address) || !(b instanceof Inet4Address) || prefix < 8 || prefix > 32) {
            return false;
        }
        int mask = -1 << (32 - prefix);
        return (number(a) & mask) == (number(b) & mask);
    }

    private static int number(InetAddress address) {
        int all = 0;
        for (byte one : address.getAddress()) {
            all = all << 8 | one & 0xFF;
        }
        return all;
    }

    private void accept() {
        while (!closed) {
            Socket client;
            try {
                client = listening.accept();
            } catch (IOException ended) {
                if (!closed) {
                    pause(200);
                }
                continue;
            }
            int same = 0;
            for (Socket other : open.keySet()) {
                if (client.getInetAddress().equals(other.getInetAddress())) {
                    same++;
                }
            }
            if (closed || open.size() >= MAX_CLIENTS || same >= MAX_EACH
                || !sameNetwork(client.getInetAddress(), here, prefix)) {
                shut(client);
                continue;
            }
            open.put(client, now() + READ_MS);
            try {
                start("tivi-passerelle-client", () -> serve(client));
            } catch (OutOfMemoryError none) {
                open.remove(client);
                shut(client);
            }
        }
    }

    /** Personne ne garde une place en écrivant ou en lisant trop lentement. */
    private void guard() {
        while (!closed) {
            pause(500);
            for (Map.Entry<Socket, Long> one : open.entrySet()) {
                if (now() > one.getValue()) {
                    shut(one.getKey());
                }
            }
        }
    }

    private static long now() {
        return System.nanoTime() / 1_000_000;
    }

    private static void pause(int ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    private void serve(Socket client) {
        try {
            client.setTcpNoDelay(true);
            try {
                handle(client);
            } catch (Refused refused) {
                send(client, refused.status, "application/json", bytes("{\"error\":\"Introuvable.\"}"));
            }
            // Ce qui n'a pas été lu ferait perdre la réponse.
            client.shutdownOutput();
            client.setSoTimeout(300);
            byte[] rest = new byte[4096];
            for (int n = 0; n < 64 && client.getInputStream().read(rest) > 0; n++) {
                continue;
            }
        } catch (IOException | RuntimeException gone) {
            // Le téléphone est parti, ou n'a pas fini sa demande.
        } finally {
            open.remove(client);
            shut(client);
        }
    }

    private static byte[] bytes(String text) {
        return text.getBytes(StandardCharsets.UTF_8);
    }

    private void handle(Socket client) throws IOException, Refused {
        InputStream in = client.getInputStream();
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        byte[] block = new byte[8192];
        int end;
        while ((end = headEnd(data.toByteArray())) < 0) {
            if (data.size() > MAX_HEAD) {
                throw new Refused(413);
            }
            more(in, block, data);
        }
        byte[] all = data.toByteArray();
        String[] lines = new String(all, 0, end, StandardCharsets.ISO_8859_1).split("\r\n", -1);
        String[] first = lines[0].split(" ", -1);
        if (end > MAX_HEAD) {
            throw new Refused(413);
        }
        if (first.length != 3 || !first[1].startsWith("/") || !first[2].startsWith("HTTP/1.")) {
            throw new Refused(400);
        }
        Map<String, String> headers = new HashMap<>();
        for (int i = 1; i < lines.length; i++) {
            int colon = lines[i].indexOf(':');
            // Deux hôtes, deux longueurs : celui qui lit l'autre se fait tromper.
            if (colon < 1 || headers.put(lines[i].substring(0, colon).toLowerCase(Locale.ROOT),
                lines[i].substring(colon + 1).trim()) != null) {
                throw new Refused(400);
            }
        }
        if (headers.containsKey("transfer-encoding")) {
            throw new Refused(400);
        }
        String size = headers.getOrDefault("content-length", "0");
        if (!size.matches("[0-9]{1,8}")) {
            throw new Refused(400);
        }
        int length = Integer.parseInt(size);
        if (length > MAX_BODY) {
            throw new Refused(413);
        }
        check(first[0], first[1], headers);
        if (first[0].equals("GET")) {
            send(client, 200, "text/html", page);
            return;
        }
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write(all, end + 4, Math.min(length, all.length - end - 4));
        while (body.size() < length) {
            more(in, block, body);
        }
        long id = next.getAndIncrement();
        Waiting one = new Waiting();
        waiting.put(id, one);
        try {
            open.replace(client, now() + ANSWER_MS + WRITE_MS);
            app.ask(id, first[1], new String(body.toByteArray(), 0, length, StandardCharsets.UTF_8));
            one.ready.await(ANSWER_MS, TimeUnit.MILLISECONDS);
        } catch (InterruptedException stopped) {
            Thread.currentThread().interrupt();
        } finally {
            waiting.remove(id);
        }
        send(client, one.status, "application/json", bytes(one.body));
    }

    private static void more(InputStream in, byte[] block, ByteArrayOutputStream into) throws IOException {
        int n = in.read(block);
        if (n < 0) {
            throw new IOException();
        }
        into.write(block, 0, n);
    }

    private static int headEnd(byte[] data) {
        for (int i = 0; i + 3 < data.length; i++) {
            if (data[i] == '\r' && data[i + 1] == '\n' && data[i + 2] == '\r' && data[i + 3] == '\n') {
                return i;
            }
        }
        return -1;
    }

    /** Ce qui est refusé avant que l'app en lise quoi que ce soit. */
    private void check(String method, String path, Map<String, String> headers) throws Refused {
        // Un site qui donne son propre nom à l'adresse de la télé n'est pas la page de la télé.
        if (!host().equals(headers.get("host"))) {
            throw new Refused(403);
        }
        if (method.equals("GET")) {
            if (!path.equals("/")) {
                throw new Refused(404);
            }
            return;
        }
        if (!method.equals("POST")) {
            throw new Refused(405);
        }
        // Tout navigateur dit de quelle page vient un POST.
        String site = headers.get("sec-fetch-site");
        String type = headers.getOrDefault("content-type", "");
        if (!("http://" + host()).equals(headers.get("origin")) || site != null && !site.equals("same-origin")
            || !type.equals("application/json") && !type.startsWith("application/json;")) {
            throw new Refused(403);
        }
        if (!path.equals("/open/hello") && !path.equals("/open") && !path.equals("/api")) {
            throw new Refused(404);
        }
    }

    private void send(Socket client, int status, String type, byte[] body) throws IOException {
        open.replace(client, now() + WRITE_MS);
        OutputStream out = client.getOutputStream();
        out.write(bytes("HTTP/1.1 " + status + " Tivi\r\nContent-Type: " + type + "; charset=utf-8\r\nContent-Length: "
            + body.length + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY"
            + "\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: " + CSP + "\r\nConnection: close\r\n\r\n"));
        out.write(body);
        out.flush();
    }
}
