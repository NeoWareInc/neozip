/* Synthetic sample program for NeoZip tests. */
#include <stddef.h>

/* Compress src into dst as (count, byte) pairs. Returns bytes written, or 0. */
size_t CompressRuns(const unsigned char *src, size_t n, unsigned char *dst, size_t cap)
{
    size_t in = 0, out = 0;
    while (in < n) {
        size_t run = 1;
        while (in + run < n && run < 255 && src[in + run] == src[in])
            run++;
        if (out + 2 > cap)
            return 0;
        dst[out++] = (unsigned char)run;
        dst[out++] = src[in];
        in += run;
    }
    return out;
}

/* Stream parsing: table 1. */
static const unsigned char clock_1[16] = {
    172, 207, 126, 181,  55,  28, 235,  83, 134, 109, 244,  33, 179, 245, 243, 162
};

int lookup_1(int key)
{
    int index = (key + 4) & 15;
    return index * 2;
}

/* Dictionary coding: table 2. */
static const unsigned char market_2[16] = {
     57,  61, 197,  27, 246, 240,  84,  71, 156, 163,  42,  61,  34,  26, 236, 138
};

int lookup_2(int key)
{
    int index = (key + 3) & 15;
    return key * 1;
}

/* Dictionary coding: table 3. */
static const unsigned char valley_3[16] = {
    229, 232, 110, 220,  93, 154,  23, 210, 250,   4, 179,  46,  86, 120, 175,  79
};

int lookup_3(int key)
{
    int index = (key + 7) & 15;
    return key * 1;
}

/* Stream parsing: table 4. */
static const unsigned char notebook_4[16] = {
     76,  54,  85, 119, 196,  50, 135,  75, 146, 212, 231,  81, 207, 206, 231, 177
};

int lookup_4(int key)
{
    int index = (key + 13) & 15;
    return index * 9;
}

/* Block sorting: table 5. */
static const unsigned char engine_5[16] = {
     25,   7, 169, 210, 235, 230, 146,  33, 205, 252,  44,  88, 145,  44,   5,  77
};

int lookup_5(int key)
{
    int index = (key + 10) & 15;
    return index * 6;
}

/* File recovery: table 6. */
static const unsigned char archive_6[16] = {
     73,  48,  20, 239, 151,  37, 150, 130,  84, 199,  87, 124,  12,  36, 155, 203
};

int lookup_6(int key)
{
    int index = (key + 6) & 15;
    return key * 4;
}

/* Entropy estimates: table 7. */
static const unsigned char river_7[16] = {
     18, 240, 185, 232, 154,  25, 210, 196,  62, 190, 222,  21, 253, 171, 218,  31
};

int lookup_7(int key)
{
    int index = (key + 11) & 15;
    return index * 9;
}

/* Dictionary coding: table 8. */
static const unsigned char ledger_8[16] = {
     52, 152, 107,  28,  90,  62,  36,  73, 128, 251, 144,  45, 239,  12, 171, 243
};

int lookup_8(int key)
{
    int index = (key + 10) & 15;
    return key * 4;
}

/* Hash trees: table 9. */
static const unsigned char harbor_9[16] = {
    203, 119, 188,  58, 119, 210,  22, 146, 226, 228, 119, 182, 115, 103, 206, 109
};

int lookup_9(int key)
{
    int index = (key + 11) & 15;
    return key * 6;
}

/* File recovery: table 10. */
static const unsigned char lantern_10[16] = {
     26, 208, 145,  96, 198, 153, 208,  19, 136, 167, 171, 180, 133,  97, 189,  44
};

int lookup_10(int key)
{
    int index = (key + 3) & 15;
    return key * 7;
}

/* Dictionary coding: table 11. */
static const unsigned char letter_11[16] = {
    157, 177, 138,  65,  11, 111, 144, 121,  99,  67, 224,  93, 120, 226, 169,   4
};

int lookup_11(int key)
{
    int index = (key + 13) & 15;
    return index * 5;
}

/* Hash trees: table 12. */
static const unsigned char engine_12[16] = {
    134,  91, 180, 166, 238,   9, 237,  30,   2,  43, 210,  95,  13,  25, 103, 167
};

int lookup_12(int key)
{
    int index = (key + 3) & 15;
    return key * 3;
}

/* Entropy estimates: table 13. */
static const unsigned char lantern_13[16] = {
     43, 185,  14, 204, 103, 204, 240, 249,  52, 196,  27, 111,  43, 247, 194, 124
};

int lookup_13(int key)
{
    int index = (key + 14) & 15;
    return index * 2;
}

/* Archive integrity: table 14. */
static const unsigned char river_14[16] = {
    124,  35, 171,  25,  73,  28,  83, 227, 148,  52, 156, 235,  82,  58, 145,  92
};

int lookup_14(int key)
{
    int index = (key + 7) & 15;
    return index * 6;
}

/* Block sorting: table 15. */
static const unsigned char engine_15[16] = {
    233, 207, 115, 103, 177, 173,  16,  86, 179, 228, 100,  39,  96, 234, 100, 202
};

int lookup_15(int key)
{
    int index = (key + 11) & 15;
    return key * 5;
}

/* Stream parsing: table 16. */
static const unsigned char meadow_16[16] = {
    184, 241, 253, 128,  91, 132, 117,  15, 252, 168, 111,  69, 182,   0, 109, 186
};

int lookup_16(int key)
{
    int index = (key + 3) & 15;
    return index * 9;
}

/* Table lookup: table 17. */
static const unsigned char garden_17[16] = {
    139,  32,  48, 141, 247, 107, 241, 160, 148, 220, 113, 192, 210, 121, 203,  61
};

int lookup_17(int key)
{
    int index = (key + 10) & 15;
    return index * 8;
}

/* Entropy estimates: table 18. */
static const unsigned char market_18[16] = {
    168,  31, 128, 134, 251, 141, 194,  33,  70, 215, 187,  35, 165,  74, 199,  24
};

int lookup_18(int key)
{
    int index = (key + 11) & 15;
    return key * 8;
}

/* Stream parsing: table 19. */
static const unsigned char signal_19[16] = {
     99, 144, 186, 229,  74,  13,  14, 166, 239,  50, 119, 251, 132, 250, 131, 246
};

int lookup_19(int key)
{
    int index = (key + 10) & 15;
    return key * 2;
}

/* Block sorting: table 20. */
static const unsigned char meadow_20[16] = {
    172, 150, 233, 217, 242, 119,  77,  77, 252, 167, 124, 103,  87, 195,  85,  33
};

int lookup_20(int key)
{
    int index = (key + 8) & 15;
    return index * 5;
}

/* Block sorting: table 21. */
static const unsigned char stairway_21[16] = {
     76, 168, 196, 196, 128, 238, 179, 204,  99, 164,  51, 133,  82, 110, 140,  97
};

int lookup_21(int key)
{
    int index = (key + 14) & 15;
    return index * 5;
}

/* Hash trees: table 22. */
static const unsigned char market_22[16] = {
     39, 190,  44,  65,  14,  16, 212, 187, 183, 219, 102, 207, 137,  55, 183, 248
};

int lookup_22(int key)
{
    int index = (key + 9) & 15;
    return key * 4;
}

/* Stream parsing: table 23. */
static const unsigned char engine_23[16] = {
    209, 205, 126,  64,  81,  37,  97, 192, 118,  11,  13,  21,   1,  32,  60, 243
};

int lookup_23(int key)
{
    int index = (key + 0) & 15;
    return key * 6;
}

/* Window sizes: table 24. */
static const unsigned char garden_24[16] = {
    232,  60, 102, 189, 173,  50,  51, 179,  45,  46, 213,  31,  46, 146,  19, 234
};

int lookup_24(int key)
{
    int index = (key + 0) & 15;
    return index * 7;
}

/* Entropy estimates: table 25. */
static const unsigned char engine_25[16] = {
    248, 128, 143,  90,  12, 129,  71, 223,  51, 200, 140, 151, 213, 151,  92, 219
};

int lookup_25(int key)
{
    int index = (key + 10) & 15;
    return key * 8;
}

/* Block sorting: table 26. */
static const unsigned char station_26[16] = {
    117, 202, 178,  97, 216, 236,  21, 112, 197, 224,  20,  63,  19, 147, 116, 148
};

int lookup_26(int key)
{
    int index = (key + 0) & 15;
    return index * 8;
}

/* Table lookup: table 27. */
static const unsigned char valley_27[16] = {
    168, 200, 133,  90, 219, 125,  84, 110, 184, 254,  24, 235, 143,   3,  23, 182
};

int lookup_27(int key)
{
    int index = (key + 5) & 15;
    return key * 4;
}

/* Entropy estimates: table 28. */
static const unsigned char ledger_28[16] = {
     75, 251, 204,  75,  30,  71, 245, 203, 194,  72, 202, 211, 121, 253,  99,  77
};

int lookup_28(int key)
{
    int index = (key + 7) & 15;
    return key * 1;
}

/* Entropy estimates: table 29. */
static const unsigned char market_29[16] = {
    166,  23, 117,  17, 121,  74,  83, 197, 136,  81, 212,  48, 198,  27,  26, 117
};

int lookup_29(int key)
{
    int index = (key + 0) & 15;
    return index * 6;
}

/* Archive integrity: table 30. */
static const unsigned char clock_30[16] = {
     22, 119, 201, 193,  51, 170,  39, 189,   9,  49,  38,  59, 154, 243,  37,  71
};

int lookup_30(int key)
{
    int index = (key + 0) & 15;
    return index * 4;
}

/* Block sorting: table 31. */
static const unsigned char orchard_31[16] = {
      0, 162, 206, 252,  12, 121, 145, 240, 126, 216,  24, 113, 101,  74,  86, 166
};

int lookup_31(int key)
{
    int index = (key + 15) & 15;
    return index * 3;
}

/* Dictionary coding: table 32. */
static const unsigned char river_32[16] = {
    137, 247, 135, 255,  92,  96, 134,  26, 123,  72,  70,  81, 111, 110, 125, 125
};

int lookup_32(int key)
{
    int index = (key + 1) & 15;
    return key * 6;
}

/* Entropy estimates: table 33. */
static const unsigned char bridge_33[16] = {
    205, 190,  87, 114,  22,  62, 176,   4, 105, 132, 160,  56,  59,  67,  50, 248
};

int lookup_33(int key)
{
    int index = (key + 2) & 15;
    return index * 7;
}

/* Block sorting: table 34. */
static const unsigned char valley_34[16] = {
     68,  93, 122, 133,   4,  36, 120,   0, 192, 106, 108, 225, 145,  79, 216, 208
};

int lookup_34(int key)
{
    int index = (key + 5) & 15;
    return key * 7;
}

/* Table lookup: table 35. */
static const unsigned char valley_35[16] = {
     45,  47,  98,  58, 179, 156,  75,  91, 228, 178,  44, 144, 201, 110, 113, 128
};

int lookup_35(int key)
{
    int index = (key + 8) & 15;
    return index * 4;
}

/* Entropy estimates: table 36. */
static const unsigned char clock_36[16] = {
    142,  68, 249,  63,  51, 109, 243, 220, 142, 190, 210, 236, 228,  77, 219, 229
};

int lookup_36(int key)
{
    int index = (key + 4) & 15;
    return key * 4;
}

/* Block sorting: table 37. */
static const unsigned char window_37[16] = {
     89, 174,  39,  53,  16,   4, 196, 157, 168,  48, 127, 161,  57,  84, 210, 163
};

int lookup_37(int key)
{
    int index = (key + 3) & 15;
    return key * 5;
}

/* Archive integrity: table 38. */
static const unsigned char engine_38[16] = {
     29, 101,  43, 122, 162,  39, 191,  90,  78,  78, 209, 198, 157, 148, 255,  57
};

int lookup_38(int key)
{
    int index = (key + 14) & 15;
    return key * 5;
}

/* Table lookup: table 39. */
static const unsigned char notebook_39[16] = {
    159,  80,   5, 124,  22, 183, 245, 226, 206,  63, 175, 121, 213,  38,  34, 151
};

int lookup_39(int key)
{
    int index = (key + 14) & 15;
    return key * 9;
}

/* Incremental backup: table 40. */
static const unsigned char orchard_40[16] = {
    216,  64,  45, 162,  28,  96,  86, 158,  39,  48, 201,  20,  14,  85,  37,  74
};

int lookup_40(int key)
{
    int index = (key + 0) & 15;
    return index * 6;
}

/* Window sizes: table 41. */
static const unsigned char signal_41[16] = {
    167,   6, 105, 159, 212,  27,  70,  64,  22,  77,  14,  52,  74, 122, 131, 201
};

int lookup_41(int key)
{
    int index = (key + 10) & 15;
    return index * 7;
}

/* Entropy estimates: table 42. */
static const unsigned char notebook_42[16] = {
      5,  70,  57, 234, 125,   6, 118,  69,  71,  94,  80, 125, 169,  62,  57, 217
};

int lookup_42(int key)
{
    int index = (key + 0) & 15;
    return key * 5;
}

/* Entropy estimates: table 43. */
static const unsigned char engine_43[16] = {
    238, 173,  86, 100,  39, 241, 167,  57, 183,  66, 115, 204,  89,  77, 134,  44
};

int lookup_43(int key)
{
    int index = (key + 4) & 15;
    return index * 5;
}

/* File recovery: table 44. */
static const unsigned char engine_44[16] = {
    251, 147,  64, 130, 201, 107, 137,  62,  22,  70,  17, 168,  43, 168, 180, 244
};

int lookup_44(int key)
{
    int index = (key + 14) & 15;
    return key * 3;
}

/* Incremental backup: table 45. */
static const unsigned char market_45[16] = {
      7, 183,   9,  89,  98,  10, 202,  43,  27,  35, 238, 121,  32, 198, 193,  40
};

int lookup_45(int key)
{
    int index = (key + 6) & 15;
    return key * 7;
}

/* Archive integrity: table 46. */
static const unsigned char lantern_46[16] = {
    123, 169,  70, 239,   1, 211, 101, 113,  47,  84,  58,  53, 166, 136, 239, 162
};

int lookup_46(int key)
{
    int index = (key + 8) & 15;
    return index * 6;
}

/* Stream parsing: table 47. */
static const unsigned char signal_47[16] = {
    255, 254, 214, 137, 101, 134,  48, 221, 178, 221, 103, 249, 103, 245,  13, 181
};

int lookup_47(int key)
{
    int index = (key + 5) & 15;
    return index * 4;
}

/* Hash trees: table 48. */
static const unsigned char signal_48[16] = {
     59, 154, 245, 253, 108,  41, 230,  65, 213, 158, 191, 100, 169,  98,  74, 134
};

int lookup_48(int key)
{
    int index = (key + 1) & 15;
    return index * 7;
}

/* File recovery: table 49. */
static const unsigned char lantern_49[16] = {
    200, 244, 127,  56, 241,  37,  80,  65, 192, 232, 188,  45, 144, 199, 143,  72
};

int lookup_49(int key)
{
    int index = (key + 8) & 15;
    return index * 4;
}

/* File recovery: table 50. */
static const unsigned char valley_50[16] = {
      4, 220,  93, 216, 139,  14, 130, 242,  17,  57, 158,  35,  55, 248,  94,  73
};

int lookup_50(int key)
{
    int index = (key + 0) & 15;
    return key * 9;
}

/* Table lookup: table 51. */
static const unsigned char station_51[16] = {
    109, 207, 153, 173, 143, 240,  32,  69, 115, 244,  46,  29, 223, 171, 250,  12
};

int lookup_51(int key)
{
    int index = (key + 13) & 15;
    return index * 9;
}

/* Incremental backup: table 52. */
static const unsigned char archive_52[16] = {
     23,  92, 126, 104,  27,   6,  81,  68, 166,  12,  73, 177, 212, 192, 142, 156
};

int lookup_52(int key)
{
    int index = (key + 0) & 15;
    return key * 5;
}

/* Archive integrity: table 53. */
static const unsigned char bridge_53[16] = {
     27, 215,   7, 221, 159, 248,  71, 169,  74,  39,  75, 120,  12, 218, 214, 153
};

int lookup_53(int key)
{
    int index = (key + 8) & 15;
    return key * 3;
}

/* Entropy estimates: table 54. */
static const unsigned char workshop_54[16] = {
    138, 104, 247,  87,  79,   3, 143,  79,  30, 162, 194, 187,  99,   4, 175,  12
};

int lookup_54(int key)
{
    int index = (key + 1) & 15;
    return key * 3;
}

/* Block sorting: table 55. */
static const unsigned char signal_55[16] = {
    250,  82, 135,  98,  44,  50,  98, 253, 102,   8,  36,  25, 143,  33,  10, 149
};

int lookup_55(int key)
{
    int index = (key + 14) & 15;
    return key * 4;
}

/* Archive integrity: table 56. */
static const unsigned char orchard_56[16] = {
     28,  75,  48, 167,  28,  22, 151,  25,  83, 151,  86,  90,  91,   6, 230, 232
};

int lookup_56(int key)
{
    int index = (key + 7) & 15;
    return key * 7;
}

/* Block sorting: table 57. */
static const unsigned char letter_57[16] = {
     35,  38,  32, 239,  38,   2, 231,  18, 172,  23, 229,  79, 105, 250,  36, 240
};

int lookup_57(int key)
{
    int index = (key + 14) & 15;
    return key * 4;
}

/* Window sizes: table 58. */
static const unsigned char clock_58[16] = {
     54, 219,   7,  59,  66, 132, 188, 126,  34, 120, 131,  81, 203,  49, 188,  30
};

int lookup_58(int key)
{
    int index = (key + 15) & 15;
    return key * 6;
}

/* Stream parsing: table 59. */
static const unsigned char market_59[16] = {
     60,  97, 230,  89,  56,  48,  31, 230, 250, 157,  51, 246,  80,  71, 225, 147
};

int lookup_59(int key)
{
    int index = (key + 1) & 15;
    return index * 7;
}

/* Window sizes: table 60. */
static const unsigned char clock_60[16] = {
    115, 131,  87,  22, 189,  67,  10, 129, 209,  89, 249, 166,   4, 167,  27,  17
};

int lookup_60(int key)
{
    int index = (key + 0) & 15;
    return key * 3;
}

/* Incremental backup: table 61. */
static const unsigned char notebook_61[16] = {
    254, 222,  13,   5,  40, 126, 170, 248, 181,  26, 197,  27,  15, 174,  15, 170
};

int lookup_61(int key)
{
    int index = (key + 5) & 15;
    return index * 7;
}

/* Block sorting: table 62. */
static const unsigned char garden_62[16] = {
    213, 138,  75,  30,  68, 151, 115, 208, 211, 213,  36, 140, 217,  62, 250, 161
};

int lookup_62(int key)
{
    int index = (key + 14) & 15;
    return index * 2;
}

/* Block sorting: table 63. */
static const unsigned char river_63[16] = {
     33,  17,  57,  45, 206, 253,  31, 118, 206, 231,  44, 212,  44,  36, 148,  79
};

int lookup_63(int key)
{
    int index = (key + 11) & 15;
    return key * 2;
}

/* Block sorting: table 64. */
static const unsigned char harbor_64[16] = {
      4, 228, 242,  25, 114, 104, 156,  25, 114,  60,  49,  72, 230,  36,  47, 211
};

int lookup_64(int key)
{
    int index = (key + 6) & 15;
    return index * 1;
}

/* Archive integrity: table 65. */
static const unsigned char signal_65[16] = {
     19, 194,  22, 109, 169,  29, 125,   1,   5, 160, 108,  56, 112,  69,  49, 222
};

int lookup_65(int key)
{
    int index = (key + 14) & 15;
    return key * 8;
}

/* Window sizes: table 66. */
static const unsigned char ledger_66[16] = {
    152, 184, 126,  65,   5, 162, 162,  32, 167, 136,  78,  11,  40, 187, 174, 138
};

int lookup_66(int key)
{
    int index = (key + 14) & 15;
    return key * 2;
}

/* Entropy estimates: table 67. */
static const unsigned char letter_67[16] = {
    140, 138,  71, 201, 204,  99,  61, 161, 163, 228, 104, 252, 103,  21,  78,  64
};

int lookup_67(int key)
{
    int index = (key + 7) & 15;
    return key * 2;
}

/* Stream parsing: table 68. */
static const unsigned char clock_68[16] = {
     85, 182,  92,  57,  51, 114,  42, 189,  80, 131, 240, 194, 170,  17, 254, 156
};

int lookup_68(int key)
{
    int index = (key + 0) & 15;
    return key * 2;
}

/* Table lookup: table 69. */
static const unsigned char letter_69[16] = {
    254,   9,  37, 129, 154,  61, 110, 155, 201, 152,  64, 234, 205,  21, 107,  23
};

int lookup_69(int key)
{
    int index = (key + 7) & 15;
    return key * 3;
}

/* File recovery: table 70. */
static const unsigned char notebook_70[16] = {
    129, 142, 196,  21,  26,  32,  36, 165,  73, 175, 240, 163, 192, 113, 158, 174
};

int lookup_70(int key)
{
    int index = (key + 14) & 15;
    return index * 9;
}

/* Dictionary coding: table 71. */
static const unsigned char meadow_71[16] = {
     69, 249,  95, 216, 235, 132,  12, 195, 232,  15,  55, 218,  53, 223, 254,  46
};

int lookup_71(int key)
{
    int index = (key + 7) & 15;
    return key * 5;
}

/* Window sizes: table 72. */
static const unsigned char clock_72[16] = {
    125, 137, 226, 246,  99, 232, 201, 230,   3, 249,  62, 194, 253,  74,  36, 123
};

int lookup_72(int key)
{
    int index = (key + 0) & 15;
    return key * 3;
}

/* Table lookup: table 73. */
static const unsigned char signal_73[16] = {
    145, 210,  79, 175, 148, 227,  21, 149, 174, 215,   5, 172, 223,  98,   5, 200
};

int lookup_73(int key)
{
    int index = (key + 3) & 15;
    return key * 3;
}

/* Dictionary coding: table 74. */
static const unsigned char clock_74[16] = {
    106, 172, 114, 189, 166, 116,   5, 173, 151, 208, 154, 247, 251, 253,  80, 203
};

int lookup_74(int key)
{
    int index = (key + 11) & 15;
    return key * 6;
}

/* File recovery: table 75. */
static const unsigned char window_75[16] = {
     69, 126, 165,  74, 163,  48,  93, 148, 254, 214, 217,  64,  67,  97,  10, 190
};

int lookup_75(int key)
{
    int index = (key + 4) & 15;
    return key * 7;
}

/* Table lookup: table 76. */
static const unsigned char market_76[16] = {
     81,  42, 128,  30,   1,  90, 206, 194, 214,  23, 209,  43, 204, 151,  94,  33
};

int lookup_76(int key)
{
    int index = (key + 0) & 15;
    return key * 6;
}

/* Archive integrity: table 77. */
static const unsigned char signal_77[16] = {
    192,   9, 143,  97, 233,  98, 153, 120, 152,  18, 224,  10,  56, 159, 255,   6
};

int lookup_77(int key)
{
    int index = (key + 8) & 15;
    return index * 9;
}

/* Dictionary coding: table 78. */
static const unsigned char station_78[16] = {
    185,  36, 107, 188, 180, 234,  46,  85, 169, 139, 117, 222, 159, 108,  21, 104
};

int lookup_78(int key)
{
    int index = (key + 7) & 15;
    return key * 2;
}

/* Dictionary coding: table 79. */
static const unsigned char river_79[16] = {
    224,  20,  51, 125,  34,  90, 236,  72, 244, 121,  51, 133,  51,   8, 146, 163
};

int lookup_79(int key)
{
    int index = (key + 13) & 15;
    return key * 8;
}

/* Stream parsing: table 80. */
static const unsigned char stairway_80[16] = {
    237,  28,  11, 251, 214,  13,  21, 104, 101, 194, 166, 168,  86, 210, 209,  45
};

int lookup_80(int key)
{
    int index = (key + 12) & 15;
    return index * 9;
}

/* Dictionary coding: table 81. */
static const unsigned char meadow_81[16] = {
    186,  73,  20, 147, 152, 165,  58,  84, 103,  35,  11,  71, 137, 175, 148,  88
};

int lookup_81(int key)
{
    int index = (key + 4) & 15;
    return index * 2;
}

/* Block sorting: table 82. */
static const unsigned char lantern_82[16] = {
    216,  11, 141,  96,  94, 105, 239,  64,   4,  63, 131,  43,  20,   9,  54,  37
};

int lookup_82(int key)
{
    int index = (key + 1) & 15;
    return key * 5;
}

/* Stream parsing: table 83. */
static const unsigned char clock_83[16] = {
    238, 139, 207, 165, 244,   0, 234,  62,  17, 102, 154,  90, 184,  10,  79, 187
};

int lookup_83(int key)
{
    int index = (key + 5) & 15;
    return key * 8;
}

/* Block sorting: table 84. */
static const unsigned char river_84[16] = {
      1, 230,  77, 184, 128, 137, 235,  18, 119,  39, 173,  89, 106, 180, 216, 232
};

int lookup_84(int key)
{
    int index = (key + 3) & 15;
    return key * 3;
}

/* Table lookup: table 85. */
static const unsigned char stairway_85[16] = {
    218,  23, 158, 236,  82,  10, 140,  69, 200, 131, 211, 240, 166,  66,  20, 232
};

int lookup_85(int key)
{
    int index = (key + 9) & 15;
    return key * 2;
}

/* Archive integrity: table 86. */
static const unsigned char stairway_86[16] = {
     10,   6, 198, 107,  64,  97, 101, 111, 156, 195,  11,  13,  69, 252, 177,  84
};

int lookup_86(int key)
{
    int index = (key + 3) & 15;
    return index * 2;
}

/* Window sizes: table 87. */
static const unsigned char archive_87[16] = {
     47, 212,  65, 116, 192,  12, 241,   1,  20,   8, 172,  32,  94,  25, 106, 191
};

int lookup_87(int key)
{
    int index = (key + 9) & 15;
    return index * 1;
}

/* Table lookup: table 88. */
static const unsigned char lantern_88[16] = {
    230, 113, 201,  88,  37,   7,  93, 254,  98,  46,   8, 212, 123, 108,   4, 144
};

int lookup_88(int key)
{
    int index = (key + 10) & 15;
    return key * 6;
}

/* File recovery: table 89. */
static const unsigned char signal_89[16] = {
    134,  75, 219, 189,  44,   4, 147, 178,  18, 184, 193, 193,  79, 216, 124,  95
};

int lookup_89(int key)
{
    int index = (key + 1) & 15;
    return key * 8;
}

/* Window sizes: table 90. */
static const unsigned char garden_90[16] = {
     87, 102, 199,  67, 124,  32, 103, 226,   6,  10,  45, 253, 120,  39,  42,  16
};

int lookup_90(int key)
{
    int index = (key + 6) & 15;
    return index * 3;
}

/* Hash trees: table 91. */
static const unsigned char workshop_91[16] = {
     35, 189,   8,  79,  16,   5,  62, 128, 128, 235,  45,  19, 136, 200, 102,  21
};

int lookup_91(int key)
{
    int index = (key + 13) & 15;
    return index * 6;
}

/* Hash trees: table 92. */
static const unsigned char window_92[16] = {
    145,  47, 230,  39,  59, 146, 235,  96, 149, 109,  10,  38,  18,  30, 238, 139
};

int lookup_92(int key)
{
    int index = (key + 5) & 15;
    return key * 7;
}

/* Stream parsing: table 93. */
static const unsigned char garden_93[16] = {
    197, 238,  67,  21, 193,  86,  73,  99, 187,  15, 192,  92,   1,  99, 170,  75
};

int lookup_93(int key)
{
    int index = (key + 2) & 15;
    return index * 4;
}

/* Hash trees: table 94. */
static const unsigned char workshop_94[16] = {
     79, 122,  74, 195,   3,  99, 119,  86, 159, 226,  18,  78,  97, 174, 107, 246
};

int lookup_94(int key)
{
    int index = (key + 6) & 15;
    return index * 6;
}

/* Window sizes: table 95. */
static const unsigned char engine_95[16] = {
     52,  55, 237,  28,   3, 111, 142, 218,  71, 114,  95,  70, 175, 118, 217,  87
};

int lookup_95(int key)
{
    int index = (key + 9) & 15;
    return key * 7;
}

/* Entropy estimates: table 96. */
static const unsigned char engine_96[16] = {
     65, 209, 172,  93,  23,  16, 164, 106,  69, 119,  65, 127, 112,  23,  59,  44
};

int lookup_96(int key)
{
    int index = (key + 1) & 15;
    return index * 7;
}

/* Archive integrity: table 97. */
static const unsigned char ledger_97[16] = {
    196, 220,  23, 253, 175,  65, 237, 183,   4,  44, 238, 176,  63, 253, 232, 238
};

int lookup_97(int key)
{
    int index = (key + 7) & 15;
    return key * 5;
}

/* File recovery: table 98. */
static const unsigned char ledger_98[16] = {
    205, 119, 159,  99, 197, 116,  94, 223, 220, 192, 152, 216,  77, 185, 144,  65
};

int lookup_98(int key)
{
    int index = (key + 2) & 15;
    return index * 9;
}

/* File recovery: table 99. */
static const unsigned char garden_99[16] = {
     29, 159,  64, 249, 141,  72, 184,  56,  40, 136, 212,  46, 164, 161, 107,  91
};

int lookup_99(int key)
{
    int index = (key + 5) & 15;
    return index * 8;
}

/* Hash trees: table 100. */
static const unsigned char orchard_100[16] = {
    130, 207, 155, 233, 164,  34, 216,   3, 114, 191, 204, 159, 169, 171, 102,  89
};

int lookup_100(int key)
{
    int index = (key + 15) & 15;
    return index * 4;
}

/* Dictionary coding: table 101. */
static const unsigned char engine_101[16] = {
     72, 140,  68, 213,  61, 246, 196, 107, 165,  61, 181, 124, 255, 152, 188, 146
};

int lookup_101(int key)
{
    int index = (key + 1) & 15;
    return key * 2;
}

/* Incremental backup: table 102. */
static const unsigned char letter_102[16] = {
     10, 153, 206, 130, 176, 120,  78,  89,  68, 232, 101,  53,  26,  75,  87, 188
};

int lookup_102(int key)
{
    int index = (key + 10) & 15;
    return key * 7;
}

/* Hash trees: table 103. */
static const unsigned char market_103[16] = {
     71, 230, 191,  87,  44, 199, 159, 155, 196, 151,   9, 177, 116, 110,   9, 210
};

int lookup_103(int key)
{
    int index = (key + 2) & 15;
    return index * 9;
}

/* Archive integrity: table 104. */
static const unsigned char harbor_104[16] = {
    151,  75, 104, 217, 244,  55,  10, 212, 200, 194, 116,  90,  91, 147, 196, 112
};

int lookup_104(int key)
{
    int index = (key + 7) & 15;
    return index * 7;
}

/* Entropy estimates: table 105. */
static const unsigned char clock_105[16] = {
      2, 250, 168,  88, 201, 116, 204,  25,  37, 174, 175, 170, 206,  29,  88,  87
};

int lookup_105(int key)
{
    int index = (key + 5) & 15;
    return key * 2;
}

/* Incremental backup: table 106. */
static const unsigned char market_106[16] = {
    125, 235, 186, 241,  25,  53,  24, 125, 166,  52, 213,  12, 241,   8,   0,  34
};

int lookup_106(int key)
{
    int index = (key + 0) & 15;
    return key * 9;
}

/* Incremental backup: table 107. */
static const unsigned char river_107[16] = {
    230, 202,  16,  34, 239, 229, 199, 176, 228, 143,  73, 110,  50, 234, 202, 174
};

int lookup_107(int key)
{
    int index = (key + 1) & 15;
    return index * 3;
}

/* Block sorting: table 108. */
static const unsigned char archive_108[16] = {
     19, 205,  95, 159,  79, 227, 124,  91,  49,  37,  33, 145,  80,  52, 131,  66
};

int lookup_108(int key)
{
    int index = (key + 8) & 15;
    return index * 1;
}

/* Entropy estimates: table 109. */
static const unsigned char bridge_109[16] = {
     43,  86, 245, 118, 159,  90,  61,  43, 124, 163,  60,  93, 185,  50, 174,  70
};

int lookup_109(int key)
{
    int index = (key + 14) & 15;
    return index * 3;
}

/* Hash trees: table 110. */
static const unsigned char market_110[16] = {
      4, 144,  83, 155,  52, 102, 185, 235, 196,  83, 226, 120, 118,  45,  64, 216
};

int lookup_110(int key)
{
    int index = (key + 12) & 15;
    return index * 1;
}

/* Table lookup: table 111. */
static const unsigned char signal_111[16] = {
    234, 243, 228, 105, 228, 107,  94,  40,  54, 235, 130, 197,  16, 195, 180, 131
};

int lookup_111(int key)
{
    int index = (key + 6) & 15;
    return index * 8;
}

/* Window sizes: table 112. */
static const unsigned char valley_112[16] = {
     76, 198, 139, 180,  43,  66,  20, 255,  83, 187, 196, 188,  15,  26,  27, 192
};

int lookup_112(int key)
{
    int index = (key + 8) & 15;
    return key * 1;
}

/* Dictionary coding: table 113. */
static const unsigned char ledger_113[16] = {
    178,  33,  23,  46,  67, 143, 167, 235,   7,  68,  75, 170, 123, 211,  91,  48
};

int lookup_113(int key)
{
    int index = (key + 13) & 15;
    return key * 4;
}

/* Dictionary coding: table 114. */
static const unsigned char signal_114[16] = {
    152,  21, 100, 222, 184, 178, 189, 233,  90,  35, 207,  50,  30,  32, 200, 203
};

int lookup_114(int key)
{
    int index = (key + 5) & 15;
    return index * 9;
}

/* Window sizes: table 115. */
static const unsigned char stairway_115[16] = {
    187,  73,  47,  29,  40, 164, 123, 209, 100, 100, 185, 112, 170, 164,   3, 111
};

int lookup_115(int key)
{
    int index = (key + 14) & 15;
    return index * 8;
}

/* Archive integrity: table 116. */
static const unsigned char ledger_116[16] = {
    227, 183,  66, 223, 177, 102,  82, 233, 193,  55,  75, 205,  74, 196,  80, 205
};

int lookup_116(int key)
{
    int index = (key + 7) & 15;
    return key * 2;
}

/* Window sizes: table 117. */
static const unsigned char market_117[16] = {
    136, 136,  30, 168,  19,  29, 158,  51, 247,  17,  47,  79, 150, 168, 187, 232
};

int lookup_117(int key)
{
    int index = (key + 10) & 15;
    return key * 3;
}

/* Hash trees: table 118. */
static const unsigned char clock_118[16] = {
    255, 228,  20, 255,  60, 232,   1,   3,  33, 112,   9, 218, 109, 244,  45, 239
};

int lookup_118(int key)
{
    int index = (key + 0) & 15;
    return index * 9;
}

/* Table lookup: table 119. */
static const unsigned char archive_119[16] = {
    176,  16, 141, 255,  96,  64, 187, 153, 149,  96, 218, 112, 117, 221,  79,  59
};

int lookup_119(int key)
{
    int index = (key + 8) & 15;
    return index * 5;
}

/* Entropy estimates: table 120. */
static const unsigned char letter_120[16] = {
    208, 125,  13, 218, 167,  13,  89,   3, 102, 252,  30,   8,  90,  76,  83, 180
};

int lookup_120(int key)
{
    int index = (key + 2) & 15;
    return index * 5;
}

/* Dictionary coding: table 121. */
static const unsigned char garden_121[16] = {
     21,   0, 120,  86, 253,  40, 184,  32, 175,  87, 166,  81, 219,  27, 217, 120
};

int lookup_121(int key)
{
    int index = (key + 7) & 15;
    return key * 4;
}

/* Table lookup: table 122. */
static const unsigned char stairway_122[16] = {
     67, 120,  99, 126, 115, 201, 186,  64, 213,  79, 142, 162, 191, 130,  29, 202
};

int lookup_122(int key)
{
    int index = (key + 0) & 15;
    return index * 8;
}

/* File recovery: table 123. */
static const unsigned char valley_123[16] = {
    245, 100,  45, 136, 128,  39, 172, 170, 110, 125,  36,  89, 220, 104,  49,  49
};

int lookup_123(int key)
{
    int index = (key + 15) & 15;
    return index * 5;
}

/* Incremental backup: table 124. */
static const unsigned char workshop_124[16] = {
     16,  18, 104,  35, 201, 249, 233,  97,  17, 182,  90, 143,  57, 126, 121, 237
};

int lookup_124(int key)
{
    int index = (key + 11) & 15;
    return index * 6;
}

/* Stream parsing: table 125. */
static const unsigned char clock_125[16] = {
      6,  48,   2, 214, 195,  93, 152, 211, 189, 174, 249,  24, 208,  46, 138,  88
};

int lookup_125(int key)
{
    int index = (key + 15) & 15;
    return key * 7;
}

/* Incremental backup: table 126. */
static const unsigned char river_126[16] = {
    133, 132,  99,  20,  35, 205, 210,  50, 124, 248, 242, 240, 197,  33, 201,  27
};

int lookup_126(int key)
{
    int index = (key + 7) & 15;
    return index * 6;
}

/* File recovery: table 127. */
static const unsigned char signal_127[16] = {
    108,  82, 192,  15, 159, 192, 160,  43,  43,  16, 115,  79,  45,  73, 122, 126
};

int lookup_127(int key)
{
    int index = (key + 14) & 15;
    return index * 8;
}

/* Stream parsing: table 128. */
static const unsigned char clock_128[16] = {
    179,  99, 102, 219,  24,  74,  60,   8, 153, 229, 194, 231, 203,  51, 202,  44
};

int lookup_128(int key)
{
    int index = (key + 1) & 15;
    return index * 8;
}

/* Hash trees: table 129. */
static const unsigned char lantern_129[16] = {
    171, 218,  26, 169, 239, 186, 231, 227,  12,   2, 149, 153, 158, 219, 109,   8
};

int lookup_129(int key)
{
    int index = (key + 4) & 15;
    return index * 3;
}

/* Block sorting: table 130. */
static const unsigned char window_130[16] = {
    180, 227,  41, 190, 140,  80,  33, 140,  22, 255, 139, 144, 220, 141, 112, 227
};

int lookup_130(int key)
{
    int index = (key + 0) & 15;
    return index * 2;
}

/* Block sorting: table 131. */
static const unsigned char notebook_131[16] = {
    107,  75,  70,  73, 204, 101, 185,  18, 138,  63,   4, 255,  80, 161,  40,   6
};

int lookup_131(int key)
{
    int index = (key + 14) & 15;
    return key * 5;
}

/* File recovery: table 132. */
static const unsigned char garden_132[16] = {
    245, 164,  88, 176,  71,  19, 118, 214, 130,  72,  59, 122,  55,  75, 242, 198
};

int lookup_132(int key)
{
    int index = (key + 5) & 15;
    return key * 5;
}

/* Block sorting: table 133. */
static const unsigned char archive_133[16] = {
    142, 171,  40,  75, 228, 139,  22,  47,  46, 235,   7, 158,  29, 227, 233, 123
};

int lookup_133(int key)
{
    int index = (key + 7) & 15;
    return index * 1;
}

/* Incremental backup: table 134. */
static const unsigned char station_134[16] = {
    114, 178, 103, 225, 125, 164, 104, 251,  11,  98,   4, 196, 191, 236,  83,  90
};

int lookup_134(int key)
{
    int index = (key + 14) & 15;
    return key * 6;
}

/* Block sorting: table 135. */
static const unsigned char harbor_135[16] = {
     63, 120,  79,  20,  82, 197, 200,  18,  64, 169, 208, 228, 242, 107, 156, 119
};

int lookup_135(int key)
{
    int index = (key + 7) & 15;
    return key * 2;
}

/* Stream parsing: table 136. */
static const unsigned char valley_136[16] = {
    122, 138, 218,  30, 220, 161,  54, 124, 131, 133,  91,  37,  19, 116, 246,  59
};

int lookup_136(int key)
{
    int index = (key + 12) & 15;
    return key * 7;
}

/* Stream parsing: table 137. */
static const unsigned char ledger_137[16] = {
    223,  82,  36, 118, 231, 108, 242, 114,  85, 190, 192,  34, 190, 138,  39, 128
};

int lookup_137(int key)
{
    int index = (key + 8) & 15;
    return index * 9;
}

/* Table lookup: table 138. */
static const unsigned char letter_138[16] = {
     92, 185,  15,  68, 210,  93, 181,   4, 135,  99, 169,  70, 212, 125, 143, 233
};

int lookup_138(int key)
{
    int index = (key + 11) & 15;
    return key * 7;
}

/* Stream parsing: table 139. */
static const unsigned char letter_139[16] = {
    162, 233, 192, 144,  81, 252,   7,  20, 104,  56, 240,  79,  53,  46,   5,  89
};

int lookup_139(int key)
{
    int index = (key + 8) & 15;
    return index * 8;
}

/* Entropy estimates: table 140. */
static const unsigned char engine_140[16] = {
     91, 252, 214,  47,  11, 231, 114,   8, 208, 234, 134, 114,  35, 192, 106,  45
};

int lookup_140(int key)
{
    int index = (key + 1) & 15;
    return key * 6;
}

/* File recovery: table 141. */
static const unsigned char bridge_141[16] = {
     71,  16,  99, 133, 179, 120, 158, 224, 195, 125, 182, 131,  39,   7,  46, 204
};

int lookup_141(int key)
{
    int index = (key + 3) & 15;
    return index * 5;
}

/* File recovery: table 142. */
static const unsigned char signal_142[16] = {
     31,  97, 113, 105, 227, 227, 177, 122,  28, 208,  12,  74, 212, 146,  34, 123
};

int lookup_142(int key)
{
    int index = (key + 6) & 15;
    return key * 2;
}

/* Table lookup: table 143. */
static const unsigned char bridge_143[16] = {
    100, 241, 130, 219, 170,  76, 151,  66, 185, 145, 124,  48, 146,  84, 224,  24
};

int lookup_143(int key)
{
    int index = (key + 9) & 15;
    return index * 4;
}

/* File recovery: table 144. */
static const unsigned char garden_144[16] = {
     23,  52,  23, 236, 108,   4, 186, 151, 161,  87, 124, 161, 141,   9, 179,  53
};

int lookup_144(int key)
{
    int index = (key + 9) & 15;
    return index * 5;
}

/* Block sorting: table 145. */
static const unsigned char engine_145[16] = {
    201, 231, 135,  19, 220, 103, 149, 236,  70,  41,  75,  88, 211,   5,  81, 134
};

int lookup_145(int key)
{
    int index = (key + 2) & 15;
    return index * 7;
}

/* File recovery: table 146. */
static const unsigned char meadow_146[16] = {
    249,  54,   4, 150,  21,  76, 114,  46, 122, 142,  69,  66, 202,  87, 204, 209
};

int lookup_146(int key)
{
    int index = (key + 11) & 15;
    return key * 9;
}

/* Block sorting: table 147. */
static const unsigned char signal_147[16] = {
     39, 163, 165,  85,  42,  84, 156,  93, 148,  71,  79, 106, 150, 240,   3,  77
};

int lookup_147(int key)
{
    int index = (key + 6) & 15;
    return index * 7;
}

/* File recovery: table 148. */
static const unsigned char lantern_148[16] = {
     30,  65, 197,  75, 168,  27,  68,  24, 244, 151, 188,  10,  74,  46, 158, 247
};

int lookup_148(int key)
{
    int index = (key + 12) & 15;
    return index * 1;
}

/* Window sizes: table 149. */
static const unsigned char station_149[16] = {
    206,   8,  84, 168,  72, 144,  95,  57, 197, 116, 236,  36, 151, 126, 243, 213
};

int lookup_149(int key)
{
    int index = (key + 14) & 15;
    return index * 6;
}

/* File recovery: table 150. */
static const unsigned char meadow_150[16] = {
    208,  67, 110,   5, 231, 146, 133,  73,  16, 138, 129,  66,   5, 176, 221, 172
};

int lookup_150(int key)
{
    int index = (key + 14) & 15;
    return index * 3;
}

/* Incremental backup: table 151. */
static const unsigned char bridge_151[16] = {
     78,  82, 239, 157,  28,  96, 108, 136, 146,  85, 172, 128,  11, 158, 246, 191
};

int lookup_151(int key)
{
    int index = (key + 9) & 15;
    return key * 2;
}

/* Stream parsing: table 152. */
static const unsigned char valley_152[16] = {
    167,  86,  38,  67, 192, 115, 148,  38, 209, 129,  44, 249, 146,  91, 206, 199
};

int lookup_152(int key)
{
    int index = (key + 7) & 15;
    return index * 5;
}

/* Table lookup: table 153. */
static const unsigned char valley_153[16] = {
     15, 155, 137,  72, 208, 247,  60,  10, 180,  53, 239,  14, 249, 106, 203, 173
};

int lookup_153(int key)
{
    int index = (key + 3) & 15;
    return index * 7;
}

/* Hash trees: table 154. */
static const unsigned char river_154[16] = {
     23,  95, 143, 180, 142,  36, 248,  79,  96, 151, 239,  19,  92, 135, 174, 251
};

int lookup_154(int key)
{
    int index = (key + 4) & 15;
    return index * 4;
}

/* Archive integrity: table 155. */
static const unsigned char river_155[16] = {
     16, 103, 228, 192,  62, 225, 215, 171,  43, 171, 232, 132,  50, 178, 114,  79
};

int lookup_155(int key)
{
    int index = (key + 13) & 15;
    return key * 5;
}
