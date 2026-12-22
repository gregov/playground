/* Signal Decay parity test: prints a Battle and a Campaign as one line of JSON each, every field and every array slot
 * (also those past their count), keys in the order of new_battle() and new_campaign() in js/decay.js, so the line is
 * byte for byte what JSON.stringify prints in the JS port. Included by the copy of sim.c that parity.sh makes. */
#include <stdio.h>
#include <stdlib.h>

static void j_str(const char *s, size_t size)
{
    putchar('"');
    for (size_t i = 0; i < size && s[i]; i++) {
        unsigned char ch = (unsigned char)s[i];
        if (ch < 0x20 || ch > 0x7e) { fprintf(stderr, "dump: not printable ASCII\n"); abort(); }
        if (ch == '"' || ch == '\\') putchar('\\');
        putchar(ch);
    }
    putchar('"');
}

static void j_ints(const int *v, int n)
{
    putchar('[');
    for (int i = 0; i < n; i++) printf(i ? ",%d" : "%d", v[i]);
    putchar(']');
}

static void j_bools(const bool *v, int n)
{
    putchar('[');
    for (int i = 0; i < n; i++) printf("%s%s", i ? "," : "", v[i] ? "true" : "false");
    putchar(']');
}

static void j_unit(const Unit *t)
{
    printf("{\"kind\":%d,\"x\":%d,\"y\":%d,\"hp\":%d,\"maxhp\":%d,\"ap\":%d,\"move\":%d,\"crew\":%d,\"facing\":%d,"
           "\"attack\":%d,\"alive\":%s,\"anchored\":%s,\"insulated\":%s,\"off\":%s,\"escaped\":%s,\"name\":",
           t->kind, t->x, t->y, t->hp, t->maxhp, t->ap, t->move, t->crew, t->facing, t->attack, t->alive ? "true" : "false",
           t->anchored ? "true" : "false", t->insulated ? "true" : "false", t->off ? "true" : "false",
           t->escaped ? "true" : "false");
    j_str(t->name, sizeof t->name);
    putchar('}');
}

static void dump_battle(const Battle *b)
{
    printf("B {\"w\":%d,\"h\":%d,\"sector\":%d,\"floor\":[", b->w, b->h, b->sector);
    for (int y = 0; y < MAP_MAX; y++) {
        printf(y ? ",[" : "[");
        for (int x = 0; x < MAP_MAX; x++) printf(x ? ",%d" : "%d", b->floor[y][x]);
        putchar(']');
    }
    printf("],\"wall\":[");
    for (int y = 0; y < MAP_MAX; y++) {
        printf(y ? ",[" : "[");
        for (int x = 0; x < MAP_MAX; x++) printf("%s[%d,%d]", x ? "," : "", b->wall[y][x][0], b->wall[y][x][1]);
        putchar(']');
    }
    printf("],\"prop\":[");
    for (int y = 0; y < MAP_MAX; y++) {
        printf(y ? ",[" : "[");
        for (int x = 0; x < MAP_MAX; x++) printf(x ? ",%d" : "%d", b->prop[y][x]);
        putchar(']');
    }
    printf("],\"fire\":[");
    for (int y = 0; y < MAP_MAX; y++) {
        if (y) putchar(',');
        j_bools(b->fire[y], MAP_MAX);
    }
    printf("],\"units\":[");
    for (int i = 0; i < MAX_UNITS; i++) {
        if (i) putchar(',');
        j_unit(&b->units[i]);
    }
    printf("],\"nunits\":%d,\"draw\":", b->nunits);
    j_ints(b->draw, MAX_PILE);
    printf(",\"ndraw\":%d,\"hand\":", b->ndraw);
    j_ints(b->hand, HAND_MAX);
    printf(",\"nhand\":%d,\"discard\":", b->nhand);
    j_ints(b->discard, MAX_PILE);
    printf(",\"ndiscard\":%d,\"round\":%d,\"air\":%d,\"gauge\":%d,\"gauge_max\":%d,\"pulls\":%d,\"meteor\":[", b->ndiscard,
           b->round, b->air, b->gauge, b->gauge_max, b->pulls);
    for (int i = 0; i < 4; i++) printf("%s[%d,%d]", i ? "," : "", b->meteor[i][0], b->meteor[i][1]);
    printf("],\"nmeteor\":%d,\"spread\":[", b->nmeteor);
    for (int i = 0; i < 6; i++) printf("%s[%d,%d]", i ? "," : "", b->spread[i][0], b->spread[i][1]);
    printf("],\"nspread\":%d,\"spawn\":[%d,%d],", b->nspread, b->spawn[0], b->spawn[1]);
    const Loot *l = &b->loot;
    printf("\"loot\":{\"scrap\":%d,\"fuel\":%d,\"survivors\":%d,\"relics\":%d,\"data\":%d,\"cards\":", l->scrap, l->fuel,
           l->survivors, l->relics, l->data);
    j_ints(l->cards, 8);
    printf(",\"ncards\":%d,\"blueprints\":%d},\"end\":%d,\"perks\":%d,\"rng\":%u,\"log\":[", l->ncards, l->blueprints,
           b->end, b->perks, b->rng);
    for (int i = 0; i < LOG_LINES; i++) {
        if (i) putchar(',');
        j_str(b->log[i], sizeof b->log[i]);
    }
    printf("],\"nlog\":%d,\"flash\":[", b->nlog);
    for (int i = 0; i < 24; i++) printf("%s[%d,%d,%d]", i ? "," : "", b->flash[i][0], b->flash[i][1], b->flash[i][2]);
    printf("],\"nflash\":%d}\n", b->nflash);
}

static void dump_campaign(const Campaign *c)
{
    printf("C {\"version\":%u,\"seed\":%u,\"rng\":%u,\"cycle\":%d,\"cycles_max\":%d,\"scrap\":%d,\"fuel\":%d,\"signal\":%d,"
           "\"techs\":%d,\"data\":%d,\"crew\":[", c->version, c->seed, c->rng, c->cycle, c->cycles_max, c->scrap, c->fuel,
           c->signal, c->techs, c->data);
    for (int i = 0; i < MAX_ROSTER; i++) {
        const Crew *cr = &c->crew[i];
        printf("%s{\"kind\":%d,\"hp\":%d,\"maxhp\":%d,\"move\":%d,\"missions\":%d,\"alive\":%s,\"squad\":%s,\"name\":",
               i ? "," : "", cr->kind, cr->hp, cr->maxhp, cr->move, cr->missions, cr->alive ? "true" : "false",
               cr->squad ? "true" : "false");
        j_str(cr->name, sizeof cr->name);
        putchar('}');
    }
    printf("],\"ncrew\":%d,\"fallen\":[", c->ncrew);
    for (int i = 0; i < MAX_FALLEN; i++) {
        const Fallen *f = &c->fallen[i];
        printf("%s{\"name\":", i ? "," : "");
        j_str(f->name, sizeof f->name);
        printf(",\"kind\":%d,\"missions\":%d,\"cycle\":%d,\"sector\":%d}", f->kind, f->missions, f->cycle, f->sector);
    }
    printf("],\"nfallen\":%d,\"lab\":%d,\"project\":%d,\"progress\":", c->nfallen, c->lab, c->project);
    j_ints(c->progress, R_COUNT);
    printf(",\"researched\":%d,\"funded\":%d,\"online\":", c->researched, c->funded);
    j_bools(c->online, NUM_MODULES);
    printf(",\"powered\":");
    j_bools(c->powered, NUM_MODULES);
    printf(",\"station\":");
    j_ints(c->station, NUM_STATIONS);
    printf(",\"deck\":");
    j_ints(c->deck, MAX_PILE);
    printf(",\"ndeck\":%d,\"sector\":", c->ndeck);
    j_ints(c->sector, NUM_SECTORS);
    printf(",\"visits\":");
    j_ints(c->visits, NUM_SECTORS);
    printf(",\"blueprints\":%d,\"debris_target\":%d,\"shop\":", c->blueprints, c->debris_target);
    j_ints(c->shop, 3);
    printf(",\"upgraded\":%s,\"over\":%s,\"won\":%s,\"news\":[", c->upgraded ? "true" : "false", c->over ? "true" : "false",
           c->won ? "true" : "false");
    for (int i = 0; i < 6; i++) {
        if (i) putchar(',');
        j_str(c->news[i], sizeof c->news[i]);
    }
    printf("],\"nnews\":%d}\n", c->nnews);
}

/* after every round: enough to see where two runs part */
static void dump_round(const Battle *b)
{
    printf("R %d %u %d %d %d %d %d %d %d %d\n", b->round, b->rng, b->end, b->nunits, b->nhand, b->ndraw, b->ndiscard,
           b->nlog, b->air, b->gauge);
}
