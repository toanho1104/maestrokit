import React from 'react';
import { Pressable, Text } from 'react-native';

export function Button(props: { title: string }) {
  return (
    <Pressable>
      <Text>{props.title}</Text>
    </Pressable>
  );
}

export default Button;
