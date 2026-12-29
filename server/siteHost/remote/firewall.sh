#!/bin/sh
# The site-visits network's wall, run as root at boot (life-archive-site-visits-firewall.service) and by each deploy:
# a session's container opens links nobody chose in advance, so it is taken as hostile and reaches the public internet
# alone, and so do the signed-in set's browser and its rounds. A connection either starts from its bridge (BRIDGES, named when
# deploy.ts makes the networks) to any private, shared,
# link-local, loopback, multicast or reserved address is dropped: the home's network, the tailnet, the host itself
# (every address of it is one of those), the other containers' networks. Dropped in the mangle table's PREROUTING,
# before routing: Tailscale's own forward chain accepts traffic for the tailnet before Docker's DOCKER-USER chain is
# reached, so a rule there would not hold it. Only a new connection is dropped: a reply to one the host made (the
# view's published port, through Docker's proxy) goes through. Each rule is added only when it is not there already, so running this again changes
# nothing. DNS needs no hole: the container asks public resolvers (gate.sh's resolv.conf), across the internet.
#
# And the signed-in browser's two doors (browserd.ts), against the host's own programs: its DevTools forwarder (9223)
# and its view (6080, published on the host's loopback as 4681) answer root's programs alone (Docker's proxy, which
# carries the published view, and Tailscale Serve, which carries it to the owner's devices), never another user's on
# the host. Rejected in the filter table's OUTPUT, where a program of the host's own sends; the bridges, in containers
# of their own, reach the forwarder across the private network, never through OUTPUT.
set -eu

BRIDGES="la-visits la-signed-in la-round"
PRIVATE="10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 100.64.0.0/10 169.254.0.0/16 127.0.0.0/8 224.0.0.0/4 240.0.0.0/4 0.0.0.0/8"

for bridge in $BRIDGES; do
  for net in $PRIVATE; do
    rule="-i $bridge -d $net -m conntrack --ctstate NEW -j DROP"
    # shellcheck disable=SC2086
    iptables -t mangle -C PREROUTING $rule 2>/dev/null || iptables -t mangle -I PREROUTING 1 $rule
  done
done

for port in 4681 6080 9223; do
  rule="-p tcp --dport $port -m owner ! --uid-owner 0 -j REJECT --reject-with tcp-reset"
  # shellcheck disable=SC2086
  iptables -C OUTPUT $rule 2>/dev/null || iptables -I OUTPUT 1 $rule
done
