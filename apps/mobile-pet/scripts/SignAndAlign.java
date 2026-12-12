import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.List;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

public class SignAndAlign {
    private static byte[] readAll(InputStream is) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int r;
        while ((r = is.read(buf)) != -1) bos.write(buf, 0, r);
        return bos.toByteArray();
    }

    // Pure-Java 4-byte zipalign for uncompressed entries (resources.arsc, PNGs, etc.)
    public static void zipAlign4(File inApk, File alignedApk) throws Exception {
        try (ZipFile zf = new ZipFile(inApk);
             FileOutputStream fos = new FileOutputStream(alignedApk);
             CountingOutputStream cos = new CountingOutputStream(fos);
             ZipOutputStream zos = new ZipOutputStream(cos)) {

            Enumeration<? extends ZipEntry> entries = zf.entries();
            java.util.Set<String> seen = new java.util.HashSet<>();
            while (entries.hasMoreElements()) {
                ZipEntry src = entries.nextElement();
                String name = src.getName().replace('\\', '/');
                if (src.isDirectory() || name.endsWith("/") || !seen.add(name)) continue;
                byte[] data = readAll(zf.getInputStream(src));

                // Android 11+ (targetSdk >= 30) REQUIRES resources.arsc to be stored UNCOMPRESSED and 4-byte aligned!
                boolean storeUncompressed = src.getMethod() == ZipEntry.STORED
                    || "resources.arsc".equals(name)
                    || name.endsWith(".png")
                    || name.endsWith(".webp");

                ZipEntry dst = new ZipEntry(name);
                dst.setTime(0L);
                if (storeUncompressed) {
                    dst.setMethod(ZipEntry.STORED);
                    dst.setSize(data.length);
                    dst.setCompressedSize(data.length);
                    CRC32 crc = new CRC32();
                    crc.update(data);
                    dst.setCrc(crc.getValue());

                    // Local file header is 30 bytes + name UTF-8 bytes + extra field length
                    int nameLen = name.getBytes(StandardCharsets.UTF_8).length;
                    long dataStartIfNoExtra = cos.count + 30L + nameLen;
                    int pad = (int) ((4L - (dataStartIfNoExtra % 4L)) % 4L);
                    if (pad > 0) {
                        dst.setExtra(new byte[pad]);
                    }
                } else {
                    dst.setMethod(ZipEntry.DEFLATED);
                }

                zos.putNextEntry(dst);
                zos.write(data);
                zos.closeEntry();
            }
        }
    }

    private static final class CountingOutputStream extends java.io.FilterOutputStream {
        long count = 0L;
        CountingOutputStream(java.io.OutputStream out) { super(out); }
        @Override public void write(int b) throws java.io.IOException { out.write(b); count++; }
        @Override public void write(byte[] b, int off, int len) throws java.io.IOException { out.write(b, off, len); count += len; }
    }

    public static void main(String[] args) throws Exception {
        File inApk = new File(args[0]);
        File alignedApk = new File(args[1]);
        File outApk = new File(args[2]);
        File ksFile = new File(args[3]);
        String alias = args[4];
        char[] pass = args[5].toCharArray();

        zipAlign4(inApk, alignedApk);

        KeyStore ks = KeyStore.getInstance("JKS");
        try (FileInputStream fis = new FileInputStream(ksFile)) {
            ks.load(fis, pass);
        }
        PrivateKey key = (PrivateKey) ks.getKey(alias, pass);
        java.security.cert.Certificate[] chain = ks.getCertificateChain(alias);
        List<X509Certificate> certs = new ArrayList<>();
        for (java.security.cert.Certificate c : chain) certs.add((X509Certificate) c);

        ApkSigner.SignerConfig sc = new ApkSigner.SignerConfig.Builder("CERT", key, certs).build();
        ApkSigner signer = new ApkSigner.Builder(Collections.singletonList(sc))
            .setInputApk(alignedApk)
            .setOutputApk(outApk)
            .setMinSdkVersion(26)
            .setV1SigningEnabled(true)
            .setV2SigningEnabled(true)
            .setV3SigningEnabled(true)
            .build();
        signer.sign();

        ApkVerifier verifier = new ApkVerifier.Builder(outApk).build();
        ApkVerifier.Result res = verifier.verify();
        if (!res.isVerified()) {
            StringBuilder sb = new StringBuilder("APK verification failed:\n");
            for (ApkVerifier.IssueWithParams err : res.getErrors()) sb.append(err).append('\n');
            throw new RuntimeException(sb.toString());
        }
        System.out.println("APK_VERIFIED v1=" + res.isVerifiedUsingV1Scheme()
            + " v2=" + res.isVerifiedUsingV2Scheme()
            + " v3=" + res.isVerifiedUsingV3Scheme());
    }
}
