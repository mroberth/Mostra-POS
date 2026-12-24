using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;

namespace PosCore.PrintAgent.Security;

public static class LocalNetworkHelper
{
    public static List<string> GetLanIpv4Addresses()
    {
        var results = new HashSet<string>(StringComparer.Ordinal);
        try
        {
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up) continue;
                if (ni.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel) continue;

                foreach (var ua in ni.GetIPProperties().UnicastAddresses)
                {
                    if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                    var ip = ua.Address;
                    if (IPAddress.IsLoopback(ip)) continue;
                    var bytes = ip.GetAddressBytes();
                    var isPrivate = bytes[0] == 10
                        || (bytes[0] == 172 && bytes[1] is >= 16 and <= 31)
                        || (bytes[0] == 192 && bytes[1] == 168);
                    if (isPrivate)
                    {
                        results.Add(ip.ToString());
                    }
                }
            }
        }
        catch
        {
            // Ignorar interfaces inaccesibles
        }

        return results.OrderBy(ip => ip, StringComparer.Ordinal).ToList();
    }

    /// <summary>
    /// Genera un certificado X.509 autofirmado en memoria con SANs para localhost,
    /// 127.0.0.1 y todas las IP LAN detectadas. Re-exporta como PFX para compatibilidad
    /// con OpenSSL (Linux) y SChannel (Windows).
    /// </summary>
    public static X509Certificate2 CreateSelfSignedDevCertificate(IEnumerable<string> lanIps)
    {
        using var rsa = RSA.Create(2048);
        var req = new CertificateRequest(
            "CN=Mostra Local Print & Scanner Agent",
            rsa,
            HashAlgorithmName.SHA256,
            RSASignaturePadding.Pkcs1);

        var san = new SubjectAlternativeNameBuilder();
        san.AddDnsName("localhost");
        san.AddIpAddress(IPAddress.Loopback);
        san.AddIpAddress(IPAddress.IPv6Loopback);

        foreach (var rawIp in lanIps)
        {
            if (IPAddress.TryParse(rawIp, out var ip))
            {
                san.AddIpAddress(ip);
            }
        }

        req.CertificateExtensions.Add(san.Build());
        req.CertificateExtensions.Add(new X509BasicConstraintsExtension(false, false, 0, true));
        req.CertificateExtensions.Add(new X509KeyUsageExtension(
            X509KeyUsageFlags.DigitalSignature | X509KeyUsageFlags.KeyEncipherment,
            critical: true));
        req.CertificateExtensions.Add(new X509EnhancedKeyUsageExtension(
            [new Oid("1.3.6.1.5.5.7.3.1")], // Server Authentication
            critical: false));

        var notBefore = DateTimeOffset.UtcNow.AddMinutes(-5);
        var notAfter = DateTimeOffset.UtcNow.AddYears(2);
        using var cert = req.CreateSelfSigned(notBefore, notAfter);

        var pfxBytes = cert.Export(X509ContentType.Pfx);
        return new X509Certificate2(pfxBytes);
    }
}
