// Fixed read-only profiles. Virgo sends only a profile ID; command
// strings live here in the isolated executor and are never accepted
// from the platform, an operator form, or an AI agent.
export const SSH_PROFILES = {
  "linux-inventory": { label: "Linux inventory", commands: [
    "hostname", "uname -a", "uptime", "df -h", "free -m"] },
  "linux-services": { label: "Linux services", commands: [
    "systemctl list-units --type=service --state=running --no-pager"] },
  "network-show": { label: "Network show commands", commands: [
    "show version", "show interfaces status", "show ip route summary"] },
  "cisco-show": { label: "Cisco IOS-XE show", commands: [
    "show version", "show interfaces status", "show vlan brief",
    "show ip arp", "show ip route summary", "show lldp neighbors"] },
  "arista-show": { label: "Arista EOS show", commands: [
    "show version", "show interfaces status", "show vlan", "show ip arp",
    "show ip route summary", "show lldp neighbors"] },
  "mikrotik-read": { label: "MikroTik read", commands: [
    "/system resource print", "/interface print", "/interface vlan print",
    "/ip arp print", "/ip route print"] },
  "pfsense-read": { label: "pfSense/OPNsense read", commands: [
    "ifconfig", "netstat -rn", "arp -an"] },
  "linux-security": { label: "Linux security posture", commands: [
    "hostname", "uname -a", "uptime", "ss -tulpn",
    "systemctl list-units --type=service --state=failed --no-pager",
    "last -n 20"] },
  "linux-network": { label: "Linux network read", commands: [
    "ip -brief address", "ip route", "ss -tulpn", "cat /etc/resolv.conf"] },
  "docker-host": { label: "Docker host read", commands: [
    "docker version",
    "docker ps --format '{{.Names}} {{.Status}}'",
    "docker images --format '{{.Repository}}:{{.Tag}}'"] },
};
export const WINRM_PROFILES = {
  "windows-inventory": { label: "Windows inventory", commands: [
    "Get-ComputerInfo | Select-Object CsName,WindowsProductName,OsVersion",
    "Get-Service | Where-Object Status -eq 'Running' | Select-Object -First 50 Name,Status",
    "Get-PSDrive -PSProvider FileSystem | Select-Object Name,Used,Free"] },
  "windows-security": { label: "Windows security posture", commands: [
    "Get-MpComputerStatus | Select-Object AntivirusEnabled,RealTimeProtectionEnabled,AntivirusSignatureLastUpdated",
    "Get-NetFirewallProfile | Select-Object Name,Enabled",
    "Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 20 | Select-Object TimeCreated,Id"] },
  "windows-network": { label: "Windows network read", commands: [
    "Get-NetIPConfiguration | Select-Object InterfaceAlias,IPv4Address",
    "Get-NetTCPConnection -State Listen | Select-Object LocalAddress,LocalPort,OwningProcess -First 50"] },
};
