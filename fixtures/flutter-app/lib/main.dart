import 'package:flutter/material.dart';
import 'package:my_app/counter.dart';
import 'package:my_app/src/theme.dart' show appTheme;

void main() {
  runApp(const MyApp());
}

class MyApp extends StatelessWidget {
  const MyApp({super.key});

  // This widget is the root of your application.
  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Flutter Demo',
      theme: appTheme,
      home: const CounterPage(title: 'Flutter Demo Home Page'),
    );
  }
}
