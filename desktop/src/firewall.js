import { run, windows } from './station.js'

const question = exe => `$ErrorActionPreference = 'Stop'
@{ on = @(Get-NetFirewallProfile -PolicyStore ActiveStore | Where-Object { [string]$_.Enabled -eq 'True' } | ForEach-Object { [string]$_.Name })
networks = @(Get-NetConnectionProfile | ForEach-Object { [string]$_.NetworkCategory })
rules = @(Get-NetFirewallApplicationFilter -Program '${exe.replaceAll("'", "''")}' -ErrorAction SilentlyContinue | Get-NetFirewallRule |
  Where-Object { [string]$_.Enabled -eq 'True' -and [string]$_.Direction -eq 'Inbound' } | ForEach-Object { @{ action = [string]$_.Action; profile = [string]$_.Profile } })
} | ConvertTo-Json -Depth 4 -Compress`

/** Whether other PCs get through in one of the networks: `on` are the profiles with a firewall. A rule that blocks beats all others. */
export function letsIn({ on, networks, rules }) {
  return networks.some(network => {
    const profile = network === 'DomainAuthenticated' ? 'Domain' : network
    if (!on.includes(profile)) return true
    const here = rules.filter(rule => rule.profile === 'Any' || rule.profile.split(', ').includes(profile))
    return here.some(rule => rule.action === 'Allow') && !here.some(rule => rule.action === 'Block')
  })
}
/** Whether the Windows firewall lets other PCs reach this program. Undefined where that cannot be told. */
export async function firewall(exe) {
  if (!windows) return undefined
  try { return letsIn(JSON.parse(await run('powershell', ['-NoProfile', '-NonInteractive', '-Command', question(exe)]))) } catch { return undefined }
}
