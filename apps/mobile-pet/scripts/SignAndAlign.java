import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;

import java.io.File;
import java.io.FileInputStream;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public class SignAndAlign {
    public static void main(String[] args) throws Exception {
        File alignedApk = new File(args[0]);
        File outApk = new File(args[1]);
        File ksFile = new File(args[2]);
        String alias = args[3];
        char[] pass = args[4].toCharArray();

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
            .setMinSdkVersion(24)
            .setV1SigningEnabled(true)
            .setV2SigningEnabled(true)
            .setV3SigningEnabled(true)
            .build();
        signer.sign();

        ApkVerifier verifier = new ApkVerifier.Builder(outApk)
            .setMinCheckedPlatformVersion(18)
            .build();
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
