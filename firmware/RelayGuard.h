#pragma once
#include <stdint.h>
#include <string.h>

// Call from the controller's serialized WebSocket event loop. Use a trusted,
// synchronized UTC clock in milliseconds. Keep the instance across reconnects.
// Boot with outputs off. Accept only live commands on the current authenticated
// socket. Never restore commands from storage or a previous socket.
class RelayGuard {
    struct Entry { char id[37]; uint64_t until; };
    Entry recent[128] = {};
    uint64_t latest = 0;

    static bool valid(const char *id) {
        if (!id || strlen(id) != 36) return false;
        for (int i = 0; i < 36; ++i) {
            char c = id[i];
            if (i == 8 || i == 13 || i == 18 || i == 23) {
                if (c != '-') return false;
            } else if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return false;
        }
        return id[14] == '4' && strchr("89ab", id[19]);
    }

public:
    // Validate operation, resource and local interlocks before calling.
    // perform() must return true only on successful local actuation.
    template<class Action>
    int run(bool authenticated, const char *id, uint64_t expires, uint64_t now, Action perform) {
        if (!authenticated || !valid(id) || !now || now < latest ||
            expires <= now || expires - now > 5000) return 401;
        latest = now;
        Entry *slot = nullptr;
        for (auto &entry : recent) {
            if (entry.until <= now) slot = &entry;
            else if (strcmp(entry.id, id) == 0) return 409;
        }
        if (!slot) return 409; // Never evict a still-live command.
        memcpy(slot->id, id, 37);
        slot->until = now + 45000;
        return perform() ? 200 : 503;
    }
};
