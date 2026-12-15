// Campaign levels. par = moves of the push-optimal solution found by the built-in solver.
module.exports = [
  {
    "id": "L01",
    "name": "First Push",
    "xsb": "#####\n#@$.#\n#####",
    "par": 1,
    "parPushes": 1
  },
  {
    "id": "L02",
    "name": "Corner Turn",
    "xsb": "######\n#@---#\n#-$--#\n###-.#\n  ####",
    "par": 6,
    "parPushes": 3
  },
  {
    "id": "L03",
    "name": "Two Crates",
    "xsb": "#######\n#.---.#\n#-$-$-#\n#--@--#\n#######",
    "par": 15,
    "parPushes": 4
  },
  {
    "id": "L04",
    "name": "Warehouse",
    "xsb": "  ####\n  #.-##\n###-$-#\n#@$---#\n###--.#\n  #####",
    "par": 20,
    "parPushes": 6
  },
  {
    "id": "L05",
    "name": "Back Alley",
    "xsb": "########\n#----..#\n#-$----#\n#@$---##\n###---#\n  #####",
    "par": 35,
    "parPushes": 10
  },
  {
    "id": "L06",
    "name": "Loading Dock",
    "xsb": "#######\n#-----#\n#--$$-#\n#--$@##\n#..-##\n##.-#\n ####",
    "par": 44,
    "parPushes": 11
  },
  {
    "id": "L07",
    "name": "Cold Storage",
    "xsb": "  #######\n  #-.---#\n###---..#\n#----$--#\n#-$-$@###\n##--###\n ####",
    "par": 58,
    "parPushes": 14
  },
  {
    "id": "L08",
    "name": "The Maze",
    "xsb": "########\n#--.---##\n#---$-$-#\n#.###-$-#\n#.-##--@#\n#--####-#\n####  ###",
    "par": 88,
    "parPushes": 16
  },
  {
    "id": "L09",
    "name": "Freight Yard",
    "xsb": "######\n#-@--#\n#-$$-####\n##------#\n #---.$-#\n##$--..##\n#----.##\n#######",
    "par": 99,
    "parPushes": 21
  },
  {
    "id": "L10",
    "name": "Grand Depot",
    "xsb": "      ####\n#######--#\n#--..--.-#\n#-$-.##--#\n#---#--$-#\n##$-#-$--#\n #-@-----#\n #########",
    "par": 145,
    "parPushes": 15
  }
];
