# Kore cluster component ownership

| Component | Owner | Version at handoff |
| --- | --- | --- |
| kube-vip API endpoint | Ansible distributes the manifests. K3s reconciles them. | `v1.0.4` |
| MetalLB controllers, CRDs, pool and advertisement | Argo CD | `v0.15.3` native |
| Cilium | Argo CD | `1.19.1` |
| Hubble TLS secrets | Cilium's certificate Job and CronJob reuse the existing CA | Follows Cilium |
| CoreDNS and metrics-server | K3s packaged add-ons | Follows K3s |

Kube-vip advertises `10.200.1.11` for the Kubernetes API. MetalLB advertises `10.200.1.10` for Traefik. On the former shared address, Cilium programmed the Traefik Service ports and dropped TCP 6443 with `Service backend not found`. Separate VIPs allow kube-vip and MetalLB to elect their leaders independently.

The DNS record `k3s-kore.it-mi-vt.infra.fraccs.com` must resolve to `10.200.1.11` for existing API clients using that name. Keep the Traefik records on `10.200.1.10`. Use a direct node IP or the new VIP to administer Kore while DNS caches expire.

## kube-vip

From `ansible/`, run `ansible-playbook playbooks/configure-k3s-kore-kube-vip.yml --check --diff` with the Kore SSH and Ansible Vault credentials. Run again without `--check --diff` to distribute the pinned manifests to every server. The playbook adds the API IP to the K3s TLS SANs, restarts servers one at a time if their certificates lack the new address, and reuses `vip.yaml` and `vip-rbac.yaml` so K3s keeps the existing AddOn identities. Verify the DaemonSet rollout through a node IP, then verify authenticated `/readyz` on the API VIP and HTTPS on the Traefik VIP.

## Argo CD updates

Renovate proposes Cilium chart and MetalLB native manifest updates. Merging a PR to the branch watched by Argo CD deploys the new revision. Both Applications use auto-sync and self-healing with automated pruning disabled. Review upstream upgrade notes before merging, especially CRD changes and Cilium's consecutive minor upgrade requirement.

## Initial MetalLB cutover

1. Keep the Application in manual sync for initial adoption. Review its diff and confirm the controller and speaker Pod templates, existing service assignment, and L2 configuration.
2. K3s reports `/var/lib/rancher/k3s/server/manifests/metallb-crds.yaml` as the legacy AddOn source. The file was already absent on all three servers at preflight. Recheck the server manifest directories before syncing and retire any legacy provisioning job that could recreate it. Run `ansible-playbook playbooks/retire-k3s-kore-metallb-addon.yml --check` from `ansible/` to preview archiving any remaining source and placing a `.skip` marker on every server. The live AddOn and its objects may still appear in the API after the source is removed. K3s `--disable=metallb-crds` would actively uninstall those objects. [K3s AddOn lifecycle](https://docs.k3s.io/installation/packaged-components)
3. Sync the MetalLB Application with pruning off. Verify the controller, all speakers, the webhook, and the `first-pool` and `default` advertisement. Check that the Traefik Service still has `10.200.1.10`, and verify client connectivity to both Traefik and the API VIP.

Before the first sync, rollback consists of restoring the archived file on the servers where it existed and removing the `.skip` markers. After the first sync, review a pinned revert through Argo CD first. The archived source was used to bootstrap older MetalLB manifests and restoring it can downgrade or replace fields on live resources. Keep Argo syncs manual until the adoption checks pass. Upgrade MetalLB separately.

## Initial Cilium cutover

For initial adoption, sync manually with pruning off. The pinned chart uses the `cilium` release name. Hubble switches from certificates rendered by Helm to the in-cluster certificate Job and CronJob, which reuse the `cilium-ca` secret. The three TLS secrets remain in place. Verify that the certificate Job completed, the CA remained the same and Hubble Relay can connect to its peers. Stop Helm upgrades of the old release after the sync. Keep the Helm history for reference because uninstalling it would delete objects now owned by Argo CD.

## Cilium bootstrap and recovery

Render and apply the same pinned chart and values as Argo CD through a healthy control-plane node. The Ansible controller needs an admin kubeconfig, `kubectl`, Helm, and access to the Cilium chart repository. This path bypasses the VIP, Argo CD, and the in-cluster Git service.

```sh
cd ansible
ansible-playbook playbooks/recover-k3s-kore-cilium.yml \
  -e kore_cilium_server=kairos \
  -e "kore_cilium_kubeconfig=$HOME/.kube/config"
```

Add `--check` to render the chart and run a server-side dry run through the direct API. For fresh bootstrap, K3s must already be configured for Cilium, including disabled Flannel, built-in network policy and kube-proxy. The values use the existing node-local API proxy at `127.0.0.1:6444`. Verify Cilium agent and operator health, pod networking, DNS, and Hubble Relay after recovery. [Cilium on K3s](https://docs.cilium.io/en/stable/installation/k3s/)
