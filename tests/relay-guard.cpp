#include "../firmware/RelayGuard.h"
#include <cassert>

int main() {
    RelayGuard relay;
    int pulses = 0;
    auto pulse = [&]() { ++pulses; return true; };
    const char *id = "4f171635-86ec-455f-bb70-f58861f90c0c";
    const char *other = "4f171635-86ec-455f-bb70-f58861f90c0d";
    assert(relay.run(false,id,6000,1000,pulse) == 401);
    assert(relay.run(true,"bad",6000,1000,pulse) == 401);
    assert(relay.run(true,id,6001,1000,pulse) == 401);
    assert(relay.run(true,id,6000,1000,pulse) == 200);
    assert(relay.run(true,other,6000,1001,[]() { return false; }) == 503);
    assert(relay.run(true,other,6000,1002,pulse) == 409);
    assert(relay.run(true,id,6000,1002,pulse) == 409);
    assert(relay.run(true,id,6000,6000,pulse) == 401);
    assert(pulses == 1);
}
