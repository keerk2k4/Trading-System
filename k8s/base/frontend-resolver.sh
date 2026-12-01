#!/bin/sh
# Mounted into the frontend at /docker-entrypoint.d/30-k8s-resolver.sh (ConfigMap etp-frontend-resolver).
# The image's nginx config uses Docker's DNS (127.0.0.11), which does not exist in Kubernetes.
# Runs after 20-envsubst has rendered the config and swaps in the pod's own DNS server (kube-dns).
set -eu
ns="$(awk '/^nameserver/ { print $2; exit }' /etc/resolv.conf)"
sed -i "s/resolver 127\.0\.0\.11 /resolver $ns /" /etc/nginx/conf.d/default.conf
echo "frontend: nginx resolver -> $ns"
